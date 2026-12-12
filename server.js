require('dotenv').config();
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

const app = express();
const port = Number(process.env.PORT || 3000);
const production = process.env.NODE_ENV === 'production';
if (!process.env.DATABASE_URL) console.warn('DATABASE_URL is not configured; database routes will be unavailable.');
if (production && (!process.env.ADMIN_API_KEY || !process.env.SESSION_SECRET)) {
  throw new Error('ADMIN_API_KEY and SESSION_SECRET must be configured in production.');
}
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: production ? { rejectUnauthorized: false } : false
});

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: {
  directives: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
    imgSrc: ["'self'", 'data:', 'https:'],
    mediaSrc: ["'self'", 'https:'],
    connectSrc: ["'self'", 'https:'],
    frameAncestors: ["'none'"]
  }
} }));
app.use(compression());
app.use(cors({ origin: process.env.PUBLIC_APP_URL || false }));
app.use(express.json({ limit: '32kb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

const hash = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const safeEqual = (a, b) => {
  const aa = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
};
const adminOnly = (req, res, next) => {
  const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!process.env.ADMIN_API_KEY || !safeEqual(token, process.env.ADMIN_API_KEY)) {
    return res.status(401).json({ error: 'Administrator authorization required.' });
  }
  next();
};
const sessionOnly = async (req, res, next) => {
  try {
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const payload = jwt.verify(token, process.env.SESSION_SECRET);
    const result = await pool.query(
      `SELECT k.id, k.status, k.expires_at, d.device_hash
       FROM access_keys k JOIN devices d ON d.access_key_id = k.id
       WHERE k.id = $1 AND d.device_hash = $2`,
      [payload.keyId, payload.deviceHash]
    );
    const key = result.rows[0];
    if (!key || key.status !== 'active' || (key.expires_at && new Date(key.expires_at) <= new Date())) {
      return res.status(401).json({ error: 'Access key is expired or inactive.' });
    }
    req.entitlement = key;
    next();
  } catch {
    res.status(401).json({ error: 'A valid streaming session is required.' });
  }
};

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'ICEBACK TV API' }));
app.get('/api/config', (_req, res) => res.json({ apkUrl: process.env.PUBLIC_APK_URL || null, whatsappNumber: process.env.WHATSAPP_NUMBER || '263788377887' }));

app.post('/api/keys/activate', async (req, res, next) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const deviceId = String(req.body?.deviceId || '').trim();
  const deviceName = String(req.body?.deviceName || 'Web device').trim().slice(0, 80);
  if (!code || !deviceId || deviceId.length > 180) return res.status(400).json({ error: 'Access key and device identifier are required.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT * FROM access_keys WHERE code_hash = $1 FOR UPDATE', [hash(code)]);
    const key = found.rows[0];
    if (!key || key.status !== 'active' || (key.expires_at && new Date(key.expires_at) <= new Date())) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'This access key is invalid, expired or revoked.' });
    }
    const deviceHash = hash(deviceId);
    const existing = await client.query('SELECT id FROM devices WHERE access_key_id = $1 AND device_hash = $2', [key.id, deviceHash]);
    if (!existing.rowCount) {
      const count = await client.query('SELECT COUNT(*)::int AS count FROM devices WHERE access_key_id = $1', [key.id]);
      if (count.rows[0].count >= key.max_devices) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'This key has reached its device limit. Contact support to reset a device.' });
      }
      await client.query('INSERT INTO devices (access_key_id, device_hash, device_name) VALUES ($1,$2,$3)', [key.id, deviceHash, deviceName]);
    } else {
      await client.query('UPDATE devices SET last_seen_at = NOW(), device_name = $3 WHERE access_key_id = $1 AND device_hash = $2', [key.id, deviceHash, deviceName]);
    }
    await client.query('COMMIT');
    const expiresIn = key.expires_at ? Math.max(60, Math.floor((new Date(key.expires_at) - Date.now()) / 1000)) : '30d';
    const token = jwt.sign({ keyId: key.id, deviceHash }, process.env.SESSION_SECRET, { expiresIn });
    res.json({ token, expiresAt: key.expires_at, maxDevices: key.max_devices, message: 'Access activated.' });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    next(error);
  } finally { client.release(); }
});

app.get('/api/keys/status', sessionOnly, async (req, res) => {
  const devices = await pool.query('SELECT device_name, first_seen_at, last_seen_at FROM devices WHERE access_key_id = $1 ORDER BY last_seen_at DESC', [req.entitlement.id]);
  res.json({ active: true, expiresAt: req.entitlement.expires_at, devices: devices.rows });
});
app.post('/api/waitlist', async (req, res, next) => {
  try {
    const customerName = String(req.body?.name || '').trim().slice(0, 100);
    const phone = String(req.body?.phone || '').replace(/[\s().-]/g, '').slice(0, 20);
    const interest = String(req.body?.interest || '');
    const tvBrand = String(req.body?.tvBrand || '').trim().slice(0, 80) || null;
    const tvModel = String(req.body?.tvModel || '').trim().slice(0, 100) || null;
    if (customerName.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
    if (!/^\+?[0-9]{7,15}$/.test(phone)) return res.status(400).json({ error: 'Enter a valid WhatsApp or phone number with country code.' });
    if (!['android_apk', 'smart_tv'].includes(interest)) return res.status(400).json({ error: 'Choose Android APK or Smart TV.' });
    if (interest === 'smart_tv' && !tvBrand) return res.status(400).json({ error: 'Choose or enter your TV brand.' });
    const result = await pool.query(
      'INSERT INTO device_waitlist (customer_name, phone, interest, tv_brand, tv_model) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [customerName, phone, interest, interest === 'smart_tv' ? tvBrand : null, interest === 'smart_tv' ? tvModel : null]
    );
    res.status(201).json({ ok: true, id: result.rows[0].id, message: 'You are on the ICEBACK TV notification list.' });
  } catch (error) { next(error); }
});

app.get('/api/catalogue', sessionOnly, async (req, res, next) => {
  try {
    const search = String(req.query.search || '').trim().slice(0, 100);
    const type = String(req.query.type || '').trim().toLowerCase();
    const values = [];
    let where = 'is_published = TRUE';
    if (search) {
      values.push('%' + search + '%');
      where += ' AND (title ILIKE $1 OR COALESCE(description, \'\') ILIKE $1 OR COALESCE(category, \'\') ILIKE $1)';
    }
    if (['movie','series','episode','live'].includes(type)) {
      values.push(type);
      where += ' AND content_type = $' + values.length;
    }
    const result = await pool.query('SELECT id,title,description,content_type,category,release_year,duration_seconds,poster_url FROM content_catalogue WHERE ' + where + ' ORDER BY created_at DESC LIMIT 250', values);
    res.json({ items: result.rows });
  } catch (e) { next(e); }
});
app.get('/api/catalogue/:id/play', sessionOnly, async (req, res, next) => {
  try {
    const result = await pool.query('SELECT id,title,playback_url FROM content_catalogue WHERE id=$1 AND is_published=TRUE', [req.params.id]);
    if (!result.rowCount || !result.rows[0].playback_url) return res.status(404).json({ error: 'This title is not available for playback yet.' });
    res.json({ id: result.rows[0].id, title: result.rows[0].title, playbackUrl: result.rows[0].playback_url });
  } catch (e) { next(e); }
});
const TV_CATEGORIES = ['kids','family','indian','action','movies','news','sports','music','documentary','lifestyle','religion','general'];
const TV_RATINGS = ['G','PG','12','15','18'];
app.get('/api/channels', sessionOnly, async (req, res, next) => {
  try {
    const category = String(req.query.category || '').toLowerCase();
    const kidsOnly = req.query.kids === 'true';
    const values = [];
    let where = 'is_published=TRUE';
    if (TV_CATEGORIES.includes(category)) { values.push(category); where += ' AND category=$' + values.length; }
    if (kidsOnly) where += " AND category='kids' AND parental_rating IN ('G','PG')";
    const result = await pool.query('SELECT id,name,channel_number,category,description,logo_url,parental_rating FROM tv_channels WHERE ' + where + ' ORDER BY sort_order,channel_number NULLS LAST,name LIMIT 250', values);
    res.json({ channels: result.rows });
  } catch (e) { next(e); }
});
app.get('/api/channels/:id/guide', sessionOnly, async (req, res, next) => {
  try {
    const result = await pool.query("SELECT id,title,synopsis,starts_at,ends_at,parental_rating FROM tv_programmes WHERE channel_id=$1 AND ends_at > NOW() - INTERVAL '2 hours' ORDER BY starts_at LIMIT 30", [req.params.id]);
    res.json({ programmes: result.rows });
  } catch (e) { next(e); }
});
app.get('/api/channels/:id/play', sessionOnly, async (req, res, next) => {
  try {
    const result = await pool.query('SELECT id,name,playback_url,parental_rating FROM tv_channels WHERE id=$1 AND is_published=TRUE', [req.params.id]);
    if (!result.rowCount || !result.rows[0].playback_url) return res.status(404).json({ error: 'This channel is not available for playback yet.' });
    res.json({ id: result.rows[0].id, title: result.rows[0].name, playbackUrl: result.rows[0].playback_url });
  } catch (e) { next(e); }
});
app.get('/api/admin/channels', adminOnly, async (_req, res, next) => {
  try {
    const result = await pool.query('SELECT id,name,channel_number,category,description,logo_url,playback_url,parental_rating,is_published,sort_order FROM tv_channels ORDER BY sort_order,channel_number NULLS LAST,name');
    res.json({ channels: result.rows });
  } catch (e) { next(e); }
});
app.post('/api/admin/channels', adminOnly, async (req, res, next) => {
  try {
    const name=String(req.body?.name||'').trim().slice(0,120), category=String(req.body?.category||'general').toLowerCase();
    const number=req.body?.channelNumber===''||req.body?.channelNumber==null?null:Number(req.body.channelNumber);
    const description=String(req.body?.description||'').trim().slice(0,1000)||null;
    const logo=String(req.body?.logoUrl||'').trim()||null, stream=String(req.body?.playbackUrl||'').trim()||null;
    const rating=String(req.body?.parentalRating||'G').toUpperCase(), published=req.body?.isPublished===true;
    const order=Number(req.body?.sortOrder||100);
    const validUrl=v=>{if(!v)return true;try{return new URL(v).protocol==='https:';}catch{return false;}};
    if(!name)return res.status(400).json({error:'Channel name is required.'});
    if(!TV_CATEGORIES.includes(category))return res.status(400).json({error:'Choose a valid channel category.'});
    if(number!==null&&(!Number.isInteger(number)||number<1||number>9999))return res.status(400).json({error:'Channel number must be between 1 and 9999.'});
    if(!TV_RATINGS.includes(rating))return res.status(400).json({error:'Choose a valid parental rating.'});
    if(!validUrl(logo)||!validUrl(stream))return res.status(400).json({error:'Logo and stream URLs must use HTTPS.'});
    if(published&&!stream)return res.status(400).json({error:'Add a licensed stream URL before publishing.'});
    const result=await pool.query('INSERT INTO tv_channels(name,channel_number,category,description,logo_url,playback_url,parental_rating,is_published,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,name,category,is_published',[name,number,category,description,logo,stream,rating,published,Number.isInteger(order)?order:100]);
    res.status(201).json({channel:result.rows[0]});
  } catch(e){next(e);}
});
app.patch('/api/admin/channels/:id', adminOnly, async (req,res,next)=>{
  try { const result=await pool.query('UPDATE tv_channels SET is_published=$2,updated_at=NOW() WHERE id=$1 RETURNING id,is_published',[req.params.id,req.body?.isPublished===true]); if(!result.rowCount)return res.status(404).json({error:'Channel not found.'}); res.json({channel:result.rows[0]}); } catch(e){next(e);}
});
app.delete('/api/admin/channels/:id', adminOnly, async (req,res,next)=>{
  try { const result=await pool.query('DELETE FROM tv_channels WHERE id=$1 RETURNING id',[req.params.id]); if(!result.rowCount)return res.status(404).json({error:'Channel not found.'}); res.json({deleted:true}); } catch(e){next(e);}
});
app.get('/api/admin/programmes', adminOnly, async (req,res,next)=>{
  try { const result=await pool.query('SELECT p.id,p.channel_id,c.name AS channel_name,p.title,p.synopsis,p.starts_at,p.ends_at,p.parental_rating FROM tv_programmes p JOIN tv_channels c ON c.id=p.channel_id WHERE p.starts_at >= NOW() - INTERVAL \'1 day\' ORDER BY p.starts_at LIMIT 500'); res.json({programmes:result.rows}); } catch(e){next(e);}
});
app.post('/api/admin/programmes', adminOnly, async (req,res,next)=>{
  try {
    const channelId=Number(req.body?.channelId),title=String(req.body?.title||'').trim().slice(0,180),synopsis=String(req.body?.synopsis||'').trim().slice(0,1000)||null;
    const starts=new Date(req.body?.startsAt),ends=new Date(req.body?.endsAt),rating=String(req.body?.parentalRating||'G').toUpperCase();
    if(!Number.isInteger(channelId)||channelId<1||!title||!Number.isFinite(starts.getTime())||!Number.isFinite(ends.getTime())||ends<=starts||!TV_RATINGS.includes(rating))return res.status(400).json({error:'Enter a channel, title, valid start/end times and rating.'});
    const result=await pool.query('INSERT INTO tv_programmes(channel_id,title,synopsis,starts_at,ends_at,parental_rating) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,title,starts_at,ends_at',[channelId,title,synopsis,starts.toISOString(),ends.toISOString(),rating]);
    res.status(201).json({programme:result.rows[0]});
  } catch(e){next(e);}
});
app.get('/api/playback/entitlement', sessionOnly, (req, res) => res.json({ allowed: true, expiresAt: req.entitlement.expires_at }));

app.get('/api/admin/verify', adminOnly, (_req, res) => res.json({ admin: true }));
app.get('/api/admin/overview', adminOnly, async (_req, res, next) => {
  try {
    const result = await pool.query(`SELECT
      COUNT(*)::int AS total_keys,
      COUNT(*) FILTER (WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW()))::int AS active_keys,
      COUNT(*) FILTER (WHERE status = 'revoked' OR (expires_at IS NOT NULL AND expires_at <= NOW()))::int AS inactive_keys,
      (SELECT COUNT(*)::int FROM devices) AS registered_devices
      FROM access_keys`);
    res.json(result.rows[0]);
  } catch (e) { next(e); }
});
app.get('/api/admin/catalogue', adminOnly, async (_req, res, next) => {
  try {
    const result = await pool.query('SELECT id,title,description,content_type,category,release_year,duration_seconds,poster_url,playback_url,is_published,created_at FROM content_catalogue ORDER BY created_at DESC LIMIT 500');
    res.json({ items: result.rows });
  } catch (e) { next(e); }
});
app.post('/api/admin/catalogue', adminOnly, async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim().slice(0, 180);
    const description = String(req.body?.description || '').trim().slice(0, 3000) || null;
    const contentType = String(req.body?.contentType || '').trim().toLowerCase();
    const category = String(req.body?.category || '').trim().slice(0, 80) || null;
    const year = req.body?.releaseYear === '' || req.body?.releaseYear == null ? null : Number(req.body.releaseYear);
    const duration = req.body?.durationSeconds === '' || req.body?.durationSeconds == null ? null : Number(req.body.durationSeconds);
    const posterUrl = String(req.body?.posterUrl || '').trim() || null;
    const playbackUrl = String(req.body?.playbackUrl || '').trim() || null;
    const published = req.body?.isPublished === true;
    const validHttps = value => { if (!value) return true; try { return new URL(value).protocol === 'https:'; } catch { return false; } };
    if (!title) return res.status(400).json({ error: 'Title is required.' });
    if (!['movie','series','episode','live'].includes(contentType)) return res.status(400).json({ error: 'Choose movie, series, episode or live.' });
    if (year !== null && (!Number.isInteger(year) || year < 1888 || year > 2200)) return res.status(400).json({ error: 'Enter a valid release year.' });
    if (duration !== null && (!Number.isInteger(duration) || duration < 1)) return res.status(400).json({ error: 'Duration must be a positive number of seconds.' });
    if (!validHttps(posterUrl) || !validHttps(playbackUrl)) return res.status(400).json({ error: 'Poster and stream URLs must use HTTPS.' });
    if (published && !playbackUrl) return res.status(400).json({ error: 'Add a playback URL before publishing this title.' });
    const result = await pool.query('INSERT INTO content_catalogue (title,description,content_type,category,release_year,duration_seconds,poster_url,playback_url,is_published) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,title,content_type,is_published', [title,description,contentType,category,year,duration,posterUrl,playbackUrl,published]);
    res.status(201).json({ item: result.rows[0] });
  } catch (e) { next(e); }
});
app.patch('/api/admin/catalogue/:id', adminOnly, async (req, res, next) => {
  try {
    const result = await pool.query('UPDATE content_catalogue SET is_published=$2, updated_at=NOW() WHERE id=$1 RETURNING id,is_published', [req.params.id, req.body?.isPublished === true]);
    if (!result.rowCount) return res.status(404).json({ error: 'Catalogue item not found.' });
    res.json({ item: result.rows[0] });
  } catch (e) { next(e); }
});
app.delete('/api/admin/catalogue/:id', adminOnly, async (req, res, next) => {
  try {
    const result = await pool.query('DELETE FROM content_catalogue WHERE id=$1 RETURNING id', [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Catalogue item not found.' });
    res.json({ deleted: true });
  } catch (e) { next(e); }
});
app.get('/api/admin/keys', adminOnly, async (_req, res, next) => {
  try {
    const result = await pool.query('SELECT id, label, status, expires_at, max_devices, created_at, revoked_at FROM access_keys ORDER BY created_at DESC LIMIT 200');
    res.json({ keys: result.rows });
  } catch (e) { next(e); }
});
app.get('/api/admin/waitlist', adminOnly, async (_req, res, next) => {
  try {
    const result = await pool.query('SELECT id, customer_name, phone, interest, tv_brand, tv_model, notified_at, created_at FROM device_waitlist ORDER BY created_at DESC LIMIT 500');
    res.json({ customers: result.rows });
  } catch (e) { next(e); }
});
app.post('/api/admin/waitlist/:id/notified', adminOnly, async (req, res, next) => {
  try {
    const result = await pool.query('UPDATE device_waitlist SET notified_at=NOW() WHERE id=$1 RETURNING id, notified_at', [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Waiting-list entry not found.' });
    res.json({ customer: result.rows[0] });
  } catch (e) { next(e); }
});
app.post('/api/admin/keys', adminOnly, async (req, res, next) => {
  try {
    const label = String(req.body?.label || '').trim().slice(0, 100);
    const maxDevices = Number(req.body?.maxDevices || 1);
    const days = req.body?.expiresInDays === undefined || req.body?.expiresInDays === null || req.body?.expiresInDays === '' ? null : Number(req.body.expiresInDays);
    const expiresAt = days !== null ? new Date(Date.now() + days * 86400000) : (req.body?.expiresAt ? new Date(req.body.expiresAt) : null);
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 36500)) return res.status(400).json({ error: 'Validity days must be a whole number from 1 to 36500.' });
    if (!Number.isInteger(maxDevices) || maxDevices < 1 || maxDevices > 20) return res.status(400).json({ error: 'maxDevices must be between 1 and 20.' });
    if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date())) return res.status(400).json({ error: 'Expiry must be a future date.' });
    const code = 'ICE-' + crypto.randomBytes(6).toString('hex').toUpperCase().match(/.{1,4}/g).join('-');
    const result = await pool.query(
      'INSERT INTO access_keys (code_hash, label, expires_at, max_devices) VALUES ($1,$2,$3,$4) RETURNING id, label, status, expires_at, max_devices, created_at',
      [hash(code), label, expiresAt, maxDevices]
    );
    res.status(201).json({ key: result.rows[0], code, warning: 'Copy this key now. It cannot be retrieved later.' });
  } catch (e) { next(e); }
});
app.post('/api/admin/keys/:id/revoke', adminOnly, async (req, res, next) => {
  try {
    const result = await pool.query("UPDATE access_keys SET status='revoked', revoked_at=NOW() WHERE id=$1 RETURNING id,status,revoked_at", [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Key not found.' });
    await pool.query('DELETE FROM playback_sessions WHERE access_key_id=$1', [req.params.id]);
    res.json({ key: result.rows[0] });
  } catch (e) { next(e); }
});
app.delete('/api/admin/devices/:id', adminOnly, async (req, res, next) => {
  try {
    const result = await pool.query('DELETE FROM devices WHERE id=$1 RETURNING id', [req.params.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Device not found.' });
    res.json({ removed: true });
  } catch (e) { next(e); }
});

app.use('/api', (err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Unexpected server error.' });
});
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
if (require.main === module) {
  app.listen(port, () => console.log(`ICEBACK TV listening on ${port}`));
}

// Vercel imports the Express app as a serverless function.
module.exports = app;
