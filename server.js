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
// Render terminates TLS and forwards client IPs through its trusted proxy.
app.set('trust proxy', 1);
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
    scriptSrc: ["'self'", 'https://cdn.jsdelivr.net', 'https://esm.sh'],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
    imgSrc: ["'self'", 'data:', 'https:'],
    mediaSrc: ["'self'", 'https:'],
    frameSrc: ["'self'", 'https://www.youtube-nocookie.com', 'https://www.scorebat.com', 'https://open.spotify.com'],
    connectSrc: ["'self'", 'https://archive.org', 'https://*.archive.org', 'https://ep-morning-dew-bjhw24ov.neonauth.c-3.eu-west-2.aws.neon.tech'],
    frameAncestors: ["'none'"]
  }
} }));
app.use(compression());
app.use(cors({ origin: process.env.PUBLIC_APP_URL || false }));
app.use(express.json({ limit: '32kb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// Free launch: no paid access keys, payment orders, VIP plans or subscriptions.
const FREE_LAUNCH_MODE = process.env.FREE_LAUNCH_MODE !== 'false';
if (FREE_LAUNCH_MODE) {
  app.use('/api/payments', (_req, res) => res.status(410).json({ error: 'ICEBACK TV is free during launch. Payments and subscriptions are disabled.' }));
  app.use('/api/admin/payments', (_req, res) => res.status(410).json({ error: 'Payment administration is disabled during the free launch.' }));
}
require('./routes/watchmode')(app);
require('./routes/hostify')(app);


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
  if (FREE_LAUNCH_MODE) {
    req.entitlement = { id: null, status: 'active', expires_at: null };
    return next();
  }
  try {
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const payload = jwt.verify(token, process.env.SESSION_SECRET);
    const result = await pool.query(
      `SELECT k.id, k.status, k.expires_at, d.device_hash
       FROM access_keys k JOIN devices d ON d.access_key_id = k.id
       WHERE k.id = $1 AND d.device_hash = $2 AND (k.expires_at IS NULL OR k.expires_at > NOW() - (COALESCE((SELECT grace_days FROM payment_settings WHERE id=1),1) * INTERVAL '1 day'))`,
      [payload.keyId, payload.deviceHash]
    );
    const key = result.rows[0];
    if (!key || key.status !== 'active') {
      return res.status(401).json({ error: 'Access key is expired or inactive.' });
    }
    req.entitlement = key;
    next();
  } catch {
    res.status(401).json({ error: 'A valid streaming session is required.' });
  }
};

const assistantLimiter = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });
app.post('/api/assistant', assistantLimiter, async (req,res) => {
  try {
    const apiKey=process.env.AI_API_KEY;
    const model=process.env.AI_MODEL;
    if(!apiKey||!model) return res.status(503).json({error:'ICEBACK AI help is not configured yet. The administrator must add AI_API_KEY and AI_MODEL in Render.'});
    const incoming=Array.isArray(req.body?.messages)?req.body.messages.slice(-8):[];
    const messages=incoming.filter(m=>['user','assistant'].includes(m?.role)&&typeof m.content==='string')
      .map(m=>({role:m.role,content:m.content.trim().slice(0,1200)})).filter(m=>m.content);
    if(!messages.length||messages[messages.length-1].role!=='user') return res.status(400).json({error:'Send a question first.'});
    const response=await fetch(process.env.AI_API_URL||'https://api.openai.com/v1/chat/completions',{
      method:'POST',headers:{'Authorization':'Bearer '+apiKey,'Content-Type':'application/json'},
      body:JSON.stringify({model,messages:[{role:'system',content:'You are ICEBACK TV Help, a friendly English-language support assistant. Help people understand ICEBACK TV, subscription packages, EcoCash and OneMoney checkout, activation, renewals, channel navigation, playback, data saver settings, Android TV setup and troubleshooting. Give clear numbered steps. Never claim a payment is verified, never request wallet PINs, OTPs, passwords or full card details, and never say content is available unless the ICEBACK service actually lists it. Explain that streams require internet data and that HD depends on provider renditions. If asked about a payment, direct users to the official payment flow and support when needed. For unrelated questions, answer briefly and safely, but make clear you are the ICEBACK TV helper.'},...messages],temperature:0.35,max_tokens:550}),
      signal:AbortSignal.timeout(20000)
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok) return res.status(502).json({error:'AI service is temporarily unavailable. Please try again later.'});
    const answer=data.choices?.[0]?.message?.content;
    if(typeof answer!=='string'||!answer.trim()) return res.status(502).json({error:'AI did not return a reply. Please try again.'});
    res.json({reply:answer.trim()});
  } catch(error) {
    console.error('ICEBACK assistant error:',error.message);
    res.status(502).json({error:'AI help could not respond just now. Please try again.'});
  }
});

// TMDB catalogue metadata: titles, posters, release dates and descriptions only.
// Playback remains with licensed providers or open-licensed media sources.
const movieDiscoveryLimiter = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false });
const movieDiscoveryCache = new Map();
app.get('/api/discovery/movies', movieDiscoveryLimiter, async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q.length < 2) return res.status(400).json({ error: 'Enter at least two characters to search movies.' });
  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) return res.json({ configured: false, results: [], message: 'Add TMDB_API_KEY in Render to show live movie and series metadata.' });
  const cacheKey = q.toLowerCase();
  const cached = movieDiscoveryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return res.json({ configured: true, results: cached.results, cached: true });
  try {
    const params = new URLSearchParams({ query: q, include_adult: 'false', language: 'en-US', page: '1', api_key: apiKey });
    const response = await fetch('https://api.themoviedb.org/3/search/multi?' + params, { signal: AbortSignal.timeout(10000) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return res.status(502).json({ error: 'Movie catalogue provider is unavailable. Check the TMDB key in Render.' });
    const results = (payload.results || []).filter(item => item.media_type === 'movie' || item.media_type === 'tv').slice(0, 12).map(item => {
      const releaseDate = item.release_date || item.first_air_date || '';
      const kind = item.media_type === 'tv' ? 'series' : 'movie';
      return {
        provider: 'TMDB', kind, id: item.id,
        title: item.title || item.name || 'Untitled',
        creator: releaseDate ? releaseDate.slice(0, 4) : 'Release date not listed',
        releaseDate,
        description: item.overview || '',
        image: item.poster_path ? 'https://image.tmdb.org/t/p/w342' + item.poster_path : '',
        url: 'https://www.themoviedb.org/' + (kind === 'series' ? 'tv/' : 'movie/') + item.id,
        embedUrl: null
      };
    });
    movieDiscoveryCache.set(cacheKey, { results, expiresAt: Date.now() + 5 * 60 * 1000 });
    if (movieDiscoveryCache.size > 250) for (const [key, value] of movieDiscoveryCache) if (value.expiresAt < Date.now()) movieDiscoveryCache.delete(key);
    res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=300');
    res.json({ configured: true, results, cached: false });
  } catch (error) {
    res.status(502).json({ error: 'Movie catalogue search timed out. Please try again.' });
  }
});

const freeMusicCache = new Map();
function cacheFreeMusic(key, data, ttlMs) {
  freeMusicCache.set(key, { data, expiresAt: Date.now() + ttlMs });
  if (freeMusicCache.size > 400) {
    for (const [entryKey, entry] of freeMusicCache) if (entry.expiresAt <= Date.now()) freeMusicCache.delete(entryKey);
    while (freeMusicCache.size > 400) freeMusicCache.delete(freeMusicCache.keys().next().value);
  }
}
let musicBrainzNextRequestAt = 0;
let musicBrainzQueue = Promise.resolve();
async function waitForMusicBrainzSlot() {
  const run = musicBrainzQueue.then(async () => {
    const delay = Math.max(0, musicBrainzNextRequestAt - Date.now());
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    musicBrainzNextRequestAt = Date.now() + 1100;
  });
  musicBrainzQueue = run.catch(() => {});
  return run;
}
let spotifyTokenCache = { token: null, expiresAt: 0 };
const discoveryLimiter = rateLimit({ windowMs: 60_000, limit: 25, standardHeaders: 'draft-7', legacyHeaders: false });
app.get('/api/discovery/search', discoveryLimiter, async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const type = String(req.query.type || 'all').toLowerCase();
  const regionCode = String(req.query.regionCode || '').toUpperCase();
  if (regionCode && !/^[A-Z]{2}$/.test(regionCode)) return res.status(400).json({ error: 'Use a two-letter country code for region search.' });
  if (q.length < 2) return res.status(400).json({ error: 'Enter at least two characters to search.' });
  if (!['all', 'video', 'music'].includes(type)) return res.status(400).json({ error: 'Choose all, video or music.' });

  const results = [];
  const providers = { youtube: { configured: Boolean(process.env.YOUTUBE_API_KEY), error: null }, spotify: { configured: Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET), error: null }, musicbrainz: { configured: true, error: null }, itunes: { configured: true, error: null } };
  if (type !== 'music' && !process.env.YOUTUBE_API_KEY) {
    providers.youtube.error = 'YouTube search is not configured. Add YOUTUBE_API_KEY to the ICEBACK-TV Render service, enable YouTube Data API v3 in Google Cloud, then redeploy.';
  }

  const jobs = [];
  if (type !== 'music' && process.env.YOUTUBE_API_KEY) {
    jobs.push((async () => {
      const params = new URLSearchParams({ part: 'snippet', q, type: 'video', maxResults: '12', safeSearch: 'moderate', order: 'relevance', key: process.env.YOUTUBE_API_KEY });
      if (regionCode) params.set('regionCode', regionCode);
      const response = await fetch('https://www.googleapis.com/youtube/v3/search?' + params, { signal: AbortSignal.timeout(12000) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message || 'YouTube search is temporarily unavailable.');
      for (const item of data.items || []) {
        const kind = item.id?.kind?.replace('youtube#', '') || 'video';
        const id = item.id?.videoId || item.id?.channelId || item.id?.playlistId;
        if (!id) continue;
        results.push({ provider: 'YouTube', kind, id, title: item.snippet?.title || 'Untitled', creator: item.snippet?.channelTitle || '', description: item.snippet?.description || '', publishedAt: item.snippet?.publishedAt || null, image: item.snippet?.thumbnails?.medium?.url || item.snippet?.thumbnails?.default?.url || '', url: kind === 'video' ? 'https://www.youtube.com/watch?v=' + encodeURIComponent(id) : kind === 'channel' ? 'https://www.youtube.com/channel/' + encodeURIComponent(id) : 'https://www.youtube.com/playlist?list=' + encodeURIComponent(id), embedUrl: kind === 'video' ? 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) : null });
      }
    })().catch(error => {
      const message = String(error.message || '');
      if (/quotaExceeded|dailyLimitExceeded/i.test(message)) providers.youtube.error = 'YouTube API daily quota has been reached. Try again tomorrow or request a quota increase.';
      else if (/keyInvalid|API key not valid|accessNotConfigured/i.test(message)) providers.youtube.error = 'YouTube API configuration error. Check YOUTUBE_API_KEY and enable YouTube Data API v3 in Google Cloud.';
      else if (/ipRefererBlocked|referer/i.test(message)) providers.youtube.error = 'The YouTube API key restrictions are blocking Render. Use server-side key restrictions, not website HTTP-referrer restrictions.';
      else providers.youtube.error = 'YouTube search is temporarily unavailable. Check the API key, API enablement and Google Cloud quota.';
    }));
  }
  if (type !== 'video') {
    jobs.push((async () => {
      try {
        const cached = freeMusicCache.get('musicbrainz:' + q.toLowerCase());
        let data = cached && cached.expiresAt > Date.now() ? cached.data : null;
        if (!data) {
          await waitForMusicBrainzSlot();
          const params = new URLSearchParams({ query: q, fmt: 'json', limit: '8' });
          const response = await fetch('https://musicbrainz.org/ws/2/release-group/?' + params, {
            headers: { Accept: 'application/json', 'User-Agent': 'ICEBACK-TV/2.1 (https://iceback-tv.onrender.com; contact: icebackmaster@gmail.com)' },
            signal: AbortSignal.timeout(12000)
          });
          if (!response.ok) throw new Error('MusicBrainz returned HTTP ' + response.status);
          data = await response.json();
          cacheFreeMusic('musicbrainz:' + q.toLowerCase(), data, 15 * 60 * 1000);
        }
        for (const item of data['release-groups'] || []) {
          if (!item.id) continue;
          const artist = (item['artist-credit'] || []).map(part => typeof part === 'string' ? part : (part.name || part.artist?.name || '') + (part.joinphrase || '')).join('');
          const title = item.title || 'Untitled release';
          const releaseDate = item['first-release-date'] || '';
          const image = 'https://coverartarchive.org/release-group/' + encodeURIComponent(item.id) + '/front-250';
          results.push({
            provider: 'MusicBrainz', kind: 'album', id: item.id, title, creator: artist,
            releaseDate, description: 'Music release metadata from MusicBrainz.',
            image, url: 'https://musicbrainz.org/release-group/' + encodeURIComponent(item.id), embedUrl: null
          });
        }
      } catch (error) { providers.musicbrainz.error = 'MusicBrainz catalogue is temporarily unavailable.'; }
    })());
    jobs.push((async () => {
      try {
        const cacheKey = 'itunes:' + q.toLowerCase() + ':' + (regionCode || 'US');
        const cached = freeMusicCache.get(cacheKey);
        let data = cached && cached.expiresAt > Date.now() ? cached.data : null;
        if (!data) {
          const params = new URLSearchParams({ term: q, media: 'music', entity: 'song', limit: '12', country: regionCode || 'US' });
          const response = await fetch('https://itunes.apple.com/search?' + params, {
            headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000)
          });
          if (!response.ok) throw new Error('iTunes Search returned HTTP ' + response.status);
          data = await response.json();
          cacheFreeMusic(cacheKey, data, 10 * 60 * 1000);
        }
        for (const item of data.results || []) {
          if (!item.trackId) continue;
          results.push({
            provider: 'Apple iTunes', kind: 'track', id: String(item.trackId),
            title: item.trackName || 'Untitled track', creator: item.artistName || '',
            description: item.collectionName || '', releaseDate: item.releaseDate || '',
            image: (item.artworkUrl100 || item.artworkUrl60 || '').replace(/\d+x\d+bb\./, '600x600bb.'),
            url: item.trackViewUrl || item.collectionViewUrl || 'https://music.apple.com/',
            embedUrl: null, previewUrl: item.previewUrl || null,
            durationMs: item.trackTimeMillis || null
          });
        }
      } catch (error) { providers.itunes.error = 'Apple music catalogue is temporarily unavailable.'; }
    })());
  }

  if (type !== 'video' && process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET) {
    jobs.push((async () => {
      if (!spotifyTokenCache.token || Date.now() >= spotifyTokenCache.expiresAt) {
        const credentials = Buffer.from(process.env.SPOTIFY_CLIENT_ID + ':' + process.env.SPOTIFY_CLIENT_SECRET).toString('base64');
        const tokenResponse = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST', headers: { Authorization: 'Basic ' + credentials, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'client_credentials' }), signal: AbortSignal.timeout(12000)
        });
        const tokenData = await tokenResponse.json().catch(() => ({}));
        if (!tokenResponse.ok || !tokenData.access_token) throw new Error('Spotify authentication failed. Check the Spotify API credentials.');
        spotifyTokenCache = { token: tokenData.access_token, expiresAt: Date.now() + Math.max(60, Number(tokenData.expires_in || 3600) - 60) * 1000 };
      }
      const params = new URLSearchParams({ q, type: 'track,artist,album,playlist', limit: '8' });
      const response = await fetch('https://api.spotify.com/v1/search?' + params, { headers: { Authorization: 'Bearer ' + spotifyTokenCache.token }, signal: AbortSignal.timeout(12000) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message || 'Spotify search is temporarily unavailable.');
      const collections = [
        ['tracks', 'track'], ['artists', 'artist'], ['albums', 'album'], ['playlists', 'playlist']
      ];
      for (const [collection, kind] of collections) {
        for (const item of data[collection]?.items || []) {
          if (!item.id) continue;
          const creator = kind === 'track' || kind === 'album' ? (item.artists || []).map(a => a.name).join(', ') : (item.owner?.display_name || item.name || '');
          const spotifyUrl = item.external_urls?.spotify || 'https://open.spotify.com/' + kind + '/' + item.id;
          results.push({ provider: 'Spotify', kind, id: item.id, title: item.name || 'Untitled', creator, description: item.album?.name || '', image: item.album?.images?.[0]?.url || item.images?.[0]?.url || '', url: spotifyUrl, embedUrl: ['track','album','playlist'].includes(kind) ? 'https://open.spotify.com/embed/' + kind + '/' + encodeURIComponent(item.id) : null });
        }
      }
    })().catch(error => { providers.spotify.error = error.message; }));
  }
  await Promise.all(jobs);
  results.sort((a, b) => (a.provider === 'YouTube' ? 0 : 1) - (b.provider === 'YouTube' ? 0 : 1));
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
  res.json({ query: q, regionCode: regionCode || 'WORLDWIDE', results, providers, message: Object.values(providers).some(p => p.configured) ? null : 'Free music discovery uses MusicBrainz and Apple iTunes automatically. Add YOUTUBE_API_KEY or optional Spotify credentials only for those extra providers.' });
});

const channelDiscoveryCache = new Map();
app.get('/api/discovery/channel/:channelId', discoveryLimiter, async (req, res) => {
  const channelId = String(req.params.channelId || '');
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(channelId)) return res.status(400).json({ error: 'Invalid YouTube channel ID.' });
  if (!process.env.YOUTUBE_API_KEY) return res.status(503).json({ error: 'YouTube channel browsing needs YOUTUBE_API_KEY in Render.' });
  const cached = channelDiscoveryCache.get(channelId);
  if (cached && cached.expiresAt > Date.now()) return res.json({ ...cached.data, cached: true });
  try {
    const cp = new URLSearchParams({ part: 'contentDetails,snippet', id: channelId, key: process.env.YOUTUBE_API_KEY });
    const cr = await fetch('https://www.googleapis.com/youtube/v3/channels?' + cp, { signal: AbortSignal.timeout(10000) });
    const cd = await cr.json().catch(() => ({}));
    if (!cr.ok) return res.status(502).json({ error: cd.error?.message || 'Could not load this channel.' });
    const channel = cd.items?.[0];
    if (!channel) return res.status(404).json({ error: 'YouTube channel not found.' });
    const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
    if (!uploads) return res.json({ channel: { id: channelId, title: channel.snippet?.title || 'Channel' }, results: [] });
    const lp = new URLSearchParams({ part: 'snippet,contentDetails', playlistId: uploads, maxResults: '12', key: process.env.YOUTUBE_API_KEY });
    const lr = await fetch('https://www.googleapis.com/youtube/v3/playlistItems?' + lp, { signal: AbortSignal.timeout(10000) });
    const ld = await lr.json().catch(() => ({}));
    if (!lr.ok) return res.status(502).json({ error: ld.error?.message || 'Could not load channel videos.' });
    const results = (ld.items || []).map(entry => {
      const id = entry.contentDetails?.videoId, snippet = entry.snippet || {};
      if (!id) return null;
      return { provider: 'YouTube', kind: 'video', id, title: snippet.title || 'Untitled', creator: channel.snippet?.title || '', description: snippet.description || '', publishedAt: snippet.publishedAt || null, image: snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || '', url: 'https://www.youtube.com/watch?v=' + encodeURIComponent(id), embedUrl: 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) };
    }).filter(Boolean);
    const data = { channel: { id: channelId, title: channel.snippet?.title || 'Channel', description: channel.snippet?.description || '', image: channel.snippet?.thumbnails?.medium?.url || '' }, results };
    channelDiscoveryCache.set(channelId, { data, expiresAt: Date.now() + 180000 });
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');res.json(data);
  } catch (_) { res.status(502).json({ error: 'Channel content request timed out. Please try again.' }); }
});


// TVmaze public catalogue proxy. No API key or account is required.
// Cache responses to respect TVmaze's public rate limits.
const tvmazeLimiter = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false });
const tvmazeCache = new Map();
async function tvmazeFetch(cacheKey, endpoint) {
  const cached = tvmazeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  const response = await fetch('https://api.tvmaze.com' + endpoint, {
    headers: { Accept: 'application/json', 'User-Agent': 'ICEBACK-TV/2.1 (TV guide; https://iceback-tv.onrender.com)' },
    signal: AbortSignal.timeout(10000)
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('TVmaze returned HTTP ' + response.status);
  const data = await response.json();
  tvmazeCache.set(cacheKey, { data, expiresAt: Date.now() + 10 * 60 * 1000 });
  if (tvmazeCache.size > 300) {
    for (const [key, value] of tvmazeCache) if (value.expiresAt <= Date.now()) tvmazeCache.delete(key);
  }
  return data;
}
app.get('/api/tvmaze/search', tvmazeLimiter, async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q.length < 2) return res.status(400).json({ error: 'Enter at least two characters to search TV shows.' });
  try {
    const data = await tvmazeFetch('search:' + q.toLowerCase(), '/search/shows?q=' + encodeURIComponent(q));
    const results = (data || []).slice(0, 18).map(entry => {
      const show = entry.show || {};
      return {
        id: show.id,
        name: show.name || 'Untitled show',
        type: show.type || '',
        language: show.language || '',
        genres: show.genres || [],
        status: show.status || '',
        premiered: show.premiered || '',
        ended: show.ended || '',
        summary: show.summary || '',
        image: show.image?.medium || show.image?.original || '',
        url: show.url || ('https://www.tvmaze.com/shows/' + show.id)
      };
    });
    res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=300');
    res.json({ provider: 'TVmaze', results });
  } catch (error) {
    console.error('TVmaze search failed:', error.message);
    res.status(502).json({ error: 'TV show search is temporarily unavailable. Please try again.' });
  }
});
app.get('/api/tvmaze/shows/:id', tvmazeLimiter, async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^\d{1,10}$/.test(id)) return res.status(400).json({ error: 'Invalid TVmaze show ID.' });
  try {
    const show = await tvmazeFetch('show:' + id, '/shows/' + id + '?embed=episodes');
    if (!show) return res.status(404).json({ error: 'TV show not found.' });
    const episodes = (show._embedded?.episodes || []).map(ep => ({
      id: ep.id, name: ep.name || 'Untitled episode',
      season: ep.season, number: ep.number,
      airdate: ep.airdate || '', airtime: ep.airtime || '',
      runtime: ep.runtime || null, summary: ep.summary || '',
      image: ep.image?.medium || ''
    }));
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    res.json({
      provider: 'TVmaze',
      show: {
        id: show.id, name: show.name, type: show.type, language: show.language,
        genres: show.genres || [], status: show.status, premiered: show.premiered,
        ended: show.ended, officialSite: show.officialSite || '',
        summary: show.summary || '', image: show.image?.original || show.image?.medium || '',
        url: show.url || ('https://www.tvmaze.com/shows/' + show.id),
        network: show.network?.name || show.webChannel?.name || '',
        schedule: show.schedule || {}
      },
      episodes
    });
  } catch (error) {
    console.error('TVmaze show lookup failed:', error.message);
    res.status(502).json({ error: 'TV show details are temporarily unavailable. Please try again.' });
  }
});

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'ICEBACK TV API' }));
app.get('/api/config', (_req, res) => res.json({ apkUrl: process.env.PUBLIC_APK_URL || null, whatsappNumber: process.env.WHATSAPP_NUMBER || '263788377887' }));


app.get('/api/payments/options', async (_req, res, next) => {
  try {
    const [packages, settings] = await Promise.all([
      pool.query("SELECT id,name,description,price,currency,duration_days,max_devices FROM payment_packages WHERE is_active=TRUE AND price>0 ORDER BY price,id"),
      pool.query('SELECT ecocash_number,ecocash_account_name,onemoney_number,onemoney_account_name,currency,grace_days FROM payment_settings WHERE id=1')
    ]);
    const config = settings.rows[0] || {};
    res.json({ packages: packages.rows, methods: {
      ecocash: { enabled: Boolean(config.ecocash_number) },
      onemoney: { enabled: Boolean(config.onemoney_number) }
    }});
  } catch (error) { next(error); }
});
app.get('/api/payments/instructions/:method', async (req,res,next) => {
  try {
    const method=String(req.params.method||'').toLowerCase();
    if(!['ecocash','onemoney'].includes(method)) return res.status(400).json({error:'Choose EcoCash or OneMoney.'});
    const result=await pool.query('SELECT ecocash_number,ecocash_account_name,onemoney_number,onemoney_account_name FROM payment_settings WHERE id=1');
    const row=result.rows[0]||{};
    const number=method==='ecocash'?row.ecocash_number:row.onemoney_number;
    const accountName=method==='ecocash'?row.ecocash_account_name:row.onemoney_account_name;
    if(!number) return res.status(404).json({error:'This payment method is not configured yet.'});
    res.set('Cache-Control','no-store');
    res.json({method,number,accountName});
  } catch(error){next(error);}
});
app.post('/api/payments/orders', async (req, res, next) => {
  try {
    const customerName = String(req.body?.customerName || '').trim().slice(0,100);
    const phone = String(req.body?.phone || '').replace(/[\s().-]/g,'').slice(0,20);
    const method = String(req.body?.method || '').toLowerCase();
    const reference = String(req.body?.providerReference || '').trim().toUpperCase().slice(0,80);
    const packageId = Number(req.body?.packageId);
    const accessCode = String(req.body?.accessKey || '').trim().toUpperCase();
    if (customerName.length < 2) return res.status(400).json({error:'Enter your full name.'});
    if (!/^[+]?[0-9]{7,15}$/.test(phone)) return res.status(400).json({error:'Enter a valid phone number with country code.'});
    if (!['ecocash','onemoney'].includes(method)) return res.status(400).json({error:'Choose EcoCash or OneMoney.'});
    if (reference.length < 4) return res.status(400).json({error:'Enter the transaction reference from your payment receipt.'});
    if (!Number.isSafeInteger(packageId) || packageId < 1) return res.status(400).json({error:'Choose a subscription package.'});
    const [pkg, settings] = await Promise.all([
      pool.query('SELECT * FROM payment_packages WHERE id=$1 AND is_active=TRUE AND price>0',[packageId]),
      pool.query('SELECT ecocash_number,onemoney_number FROM payment_settings WHERE id=1')
    ]);
    if (!pkg.rowCount) return res.status(400).json({error:'This package is not currently available.'});
    const paymentDestination = settings.rows[0]?.[method+'_number'];
    if (!paymentDestination) return res.status(503).json({error:'This payment method is not configured yet. Please contact ICEBACK TV support.'});
    let accessKeyId = null;
    if (accessCode) {
      const keyResult = await pool.query("SELECT id,status FROM access_keys WHERE code_hash=$1",[hash(accessCode)]);
      if (!keyResult.rowCount || keyResult.rows[0].status==='revoked') return res.status(400).json({error:'The existing access key is invalid or revoked.'});
      accessKeyId = keyResult.rows[0].id;
    }
    const p = pkg.rows[0];
    const result = await pool.query(
      'INSERT INTO payment_orders(customer_name,phone,method,provider_reference,package_id,package_name,amount,currency,duration_days,max_devices,access_key_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,status,amount,currency,package_name,created_at',
      [customerName,phone,method,reference,p.id,p.name,p.price,p.currency,p.duration_days,p.max_devices,accessKeyId]
    );
    res.status(201).json({order:result.rows[0],message:'Payment submitted for manual verification. Your access will not change until an administrator confirms the transaction.'});
  } catch (error) {
    if (error.code==='23505') return res.status(409).json({error:'That transaction reference has already been submitted for this payment method.'});
    next(error);
  }
});

app.post('/api/keys/activate', async (req, res, next) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const deviceId = String(req.body?.deviceId || '').trim();
  const deviceName = String(req.body?.deviceName || 'Web device').trim().slice(0, 80);
  if (!code || !deviceId || deviceId.length > 180) return res.status(400).json({ error: 'Access key and device identifier are required.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query("SELECT *, (expires_at IS NULL OR expires_at > NOW() - (COALESCE((SELECT grace_days FROM payment_settings WHERE id=1),1) * INTERVAL '1 day')) AS within_grace FROM access_keys WHERE code_hash = $1 FOR UPDATE", [hash(code)]);
    const key = found.rows[0];
    if (!key || key.status !== 'active' || !key.within_grace) {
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
    // The database entitlement is checked on every protected request, so a longer session token lets renewals extend access without forcing TV reactivation.
    const token = jwt.sign({ keyId: key.id, deviceHash }, process.env.SESSION_SECRET, { expiresIn: '90d' });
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
const TV_CATEGORIES = ['kids','family','indian','action','movies','news','sports','music','documentary','lifestyle','religion','general','zimbabwe'];

const tvGuideCache = new Map();
async function fetchTVGuide(pathname, cacheKey) {
  const apiKey = process.env.TV_GUIDE_API_KEY;
  if (!apiKey) return { configured: false, data: [], meta: null };
  const cached = tvGuideCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.payload;
  const response = await fetch('https://api.tvguideapi.com/v1' + pathname, {
    headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(12000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error('TV Guide provider request failed.');
    error.status = response.status;
    throw error;
  }
  const result = { configured: true, data: Array.isArray(payload.data) ? payload.data : [], meta: payload.meta || null };
  tvGuideCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, payload: result });
  return result;
}
function sendTVGuideError(res, error) {
  console.warn('TV Guide API request failed:', error.status || error.name || 'unknown');
  if (error.status === 401) return res.status(502).json({ error: 'The TV Guide API key was rejected. Check TV_GUIDE_API_KEY in Render.' });
  if (error.status === 429) return res.status(503).json({ error: 'The TV Guide API rate limit was reached. Please try again later.' });
  if (error.status === 403 || error.status === 402) return res.status(503).json({ error: 'This TV Guide feature is not included in the current API plan.' });
  return res.status(502).json({ error: 'The TV Guide service is temporarily unavailable. Please try again later.' });
}

const sportsLimiter = rateLimit({ windowMs: 60000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false });
// Free football video discovery. YouTube RSS feeds are read from verified rights-holder channels;
// ScoreBat's optional free-feed endpoint supplies older official-source match videos.
// Neither source grants ICEBACK any broadcast rights; playback remains with the publisher.
const sportsVideoCache = new Map();
const OFFICIAL_FOOTBALL_CHANNELS = [
  { name: 'FIFA', channelId: 'UCpcTrCXblq78GZrTUTLWeBw', channelUrl: 'https://www.youtube.com/@fifa', region: 'World football' },
  { name: 'UEFA', channelId: 'UCyGa1YEx9ST66rYrJTGIKOw', channelUrl: 'https://www.youtube.com/@UEFA', region: 'European competitions' },
  { name: 'Premier League', channelId: 'UCG5qGWdu8nIRZqJ_GgDwQ-w', channelUrl: 'https://www.youtube.com/@premierleague', region: 'English football' },
  { name: 'CAF TV', channelId: 'UCr5K057x3mHroPHsNk9OiwA', channelUrl: 'https://www.youtube.com/@CAF_TV', region: 'African football' }
];
const xmlDecode = value => String(value || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
function xmlTag(entry, tag) {
  const match = entry.match(new RegExp('<' + tag.replace(':', '\\:') + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + tag.replace(':', '\\:') + '>','i'));
  return match ? xmlDecode(match[1]) : '';
}
function footballVideoCategory(title) {
  const value = String(title || '').toLowerCase();
  if (/\b(full match|full game|match replay|full replay|replay)\b/.test(value)) return 'replays';
  if (/\b(goals?|goal compilation|every goal|all goals)\b/.test(value)) return 'goals';
  if (/\b(highlights?|extended highlights|matchday review|match recap)\b/.test(value)) return 'highlights';
  return 'other';
}
async function fetchOfficialYoutubeFeed(channel) {
  const response = await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + encodeURIComponent(channel.channelId), {
    headers: { 'User-Agent': 'ICEBACK-MEDIA/1.0 (+https://iceback-tv.onrender.com)' },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('Official YouTube feed unavailable for ' + channel.name + '.');
  const xml = await response.text();
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)].map(match => match[1]);
  return entries.map(entry => {
    const id = xmlTag(entry, 'yt:videoId');
    const title = xmlTag(entry, 'title');
    const category = footballVideoCategory(title);
    if (!id || category === 'other') return null;
    return {
      id: 'youtube:' + id, provider: 'YouTube', publisher: channel.name, category,
      title, publishedAt: xmlTag(entry, 'published'),
      thumbnail: 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/hqdefault.jpg',
      sourceUrl: 'https://www.youtube.com/watch?v=' + encodeURIComponent(id),
      embedUrl: 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id),
      channelUrl: channel.channelUrl
    };
  }).filter(Boolean);
}
async function fetchScoreBatFreeFeed() {
  const token = process.env.SCOREBAT_API_TOKEN;
  if (!token) return { configured: false, videos: [], message: 'Optional: add SCOREBAT_API_TOKEN to enable ScoreBat’s free archive feed.' };
  const url = new URL('https://www.scorebat.com/video-api/v3/free-feed/');
  url.searchParams.set('token', token);
  const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(response.status === 403 ? 'ScoreBat token or free-plan access was rejected.' : 'ScoreBat free video feed is temporarily unavailable.');
  const payload = await response.json();
  const matches = Array.isArray(payload.response) ? payload.response : [];
  const videos = [];
  for (const match of matches) {
    for (const video of Array.isArray(match.videos) ? match.videos : []) {
      if (!video.url || !/^https:\/\/www\.scorebat\.com\//i.test(video.url)) continue;
      const category = footballVideoCategory((match.title || '') + ' ' + (video.title || ''));
      if (category === 'other') continue;
      videos.push({
        id: 'scorebat:' + String(video.id || video.url), provider: 'ScoreBat', publisher: 'Official-source video',
        category, title: [match.title, video.title].filter(Boolean).join(' — '),
        competition: match.competition || '', publishedAt: match.date || null,
        thumbnail: match.thumbnail || '', sourceUrl: video.url, embedUrl: video.url
      });
    }
  }
  return { configured: true, videos, message: 'ScoreBat free feed contains selected older matches; fresh team, competition and live-stream feeds are not included in its free plan.' };
}
app.get('/api/sports/videos', sportsLimiter, async (req, res) => {
  const category = String(req.query.category || 'all').toLowerCase();
  if (!['all','highlights','goals','replays'].includes(category)) return res.status(400).json({ error: 'Choose all, highlights, goals or replays.' });
  const cacheKey = 'football-videos:' + category;
  const cached = sportsVideoCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return res.json(cached.data);
  const [youtubeResults, scorebatResult] = await Promise.all([
    Promise.allSettled(OFFICIAL_FOOTBALL_CHANNELS.map(fetchOfficialYoutubeFeed)),
    fetchScoreBatFreeFeed().then(value => ({ status: 'fulfilled', value })).catch(reason => ({ status: 'rejected', reason }))
  ]);
  const videos = [];
  const sources = [];
  const errors = [];
  const availablePublishers = [];
  youtubeResults.forEach((result, index) => {
    if (result.status === 'fulfilled') { videos.push(...result.value); availablePublishers.push(OFFICIAL_FOOTBALL_CHANNELS[index].name); }
    else errors.push('Official YouTube feed unavailable for ' + OFFICIAL_FOOTBALL_CHANNELS[index].name + '.');
  });
  if (availablePublishers.length) sources.push({ provider: 'YouTube RSS', configured: true, publishers: availablePublishers });
  if (scorebatResult.status === 'fulfilled') {
    videos.push(...scorebatResult.value.videos);
    sources.push({ provider: 'ScoreBat Free Feed', configured: scorebatResult.value.configured, message: scorebatResult.value.message });
  } else errors.push(scorebatResult.reason?.message || 'ScoreBat feed unavailable.');
  const unique = [...new Map(videos.map(video => [video.id, video])).values()]
    .filter(video => category === 'all' || video.category === category)
    .sort((a,b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0))
    .slice(0,60);
  const result = {
    category, videos: unique, sources, errors,
    liveNote: 'These feeds provide published video uploads, not a guaranteed live match stream. Check the official live destinations below for broadcasts available in your region.',
    updatedAt: new Date().toISOString()
  };
  sportsVideoCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60 * 1000, data: result });
  if (sportsVideoCache.size > 20) for (const [key,item] of sportsVideoCache) if (item.expiresAt < Date.now()) sportsVideoCache.delete(key);
  res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=300');
  res.json(result);
});

// Discover currently-live broadcasts from ICEBACK's verified football publisher allowlist.
// One YouTube search request is cached for 30 minutes to respect the default free quota.
const officialLiveVideoCache = { data: null, expiresAt: 0 };
app.get('/api/sports/live-videos', sportsLimiter, async (_req, res) => {
  const officialChannels = new Map(OFFICIAL_FOOTBALL_CHANNELS.map(channel => [channel.channelId, channel]));
  const fallback = OFFICIAL_FOOTBALL_CHANNELS.map(channel => ({
    publisher: channel.name, channelUrl: channel.channelUrl, region: channel.region
  }));
  if (officialLiveVideoCache.data && officialLiveVideoCache.expiresAt > Date.now()) {
    return res.json({ ...officialLiveVideoCache.data, cached: true });
  }
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return res.json({
    configured: false, videos: [], publishers: fallback,
    message: 'Live video discovery needs YOUTUBE_API_KEY. Official publisher links remain available.'
  });
  try {
    const params = new URLSearchParams({
      part: 'snippet', q: 'football', type: 'video', eventType: 'live',
      maxResults: '50', regionCode: 'ZW', safeSearch: 'moderate', key: apiKey
    });
    const response = await fetch('https://www.googleapis.com/youtube/v3/search?' + params, {
      signal: AbortSignal.timeout(12000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const reason = payload.error?.errors?.[0]?.reason || '';
      const message = reason === 'quotaExceeded'
        ? 'YouTube live discovery quota has been reached. Official publisher links are still available.'
        : 'YouTube live discovery is temporarily unavailable. Official publisher links are still available.';
      return res.json({ configured: true, videos: [], publishers: fallback, message });
    }
    const videos = (payload.items || []).map(item => {
      const channel = officialChannels.get(item.snippet?.channelId);
      const id = item.id?.videoId;
      if (!channel || !id || item.snippet?.liveBroadcastContent !== 'live') return null;
      return {
        id: 'youtube-live:' + id, provider: 'YouTube Live', publisher: channel.name,
        title: item.snippet?.title || channel.name + ' live football',
        publishedAt: item.snippet?.publishedAt || null,
        thumbnail: item.snippet?.thumbnails?.high?.url || item.snippet?.thumbnails?.medium?.url || '',
        sourceUrl: 'https://www.youtube.com/watch?v=' + encodeURIComponent(id),
        embedUrl: 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id),
        channelUrl: channel.channelUrl, live: true
      };
    }).filter(Boolean);
    const result = {
      configured: true, videos, publishers: fallback,
      message: videos.length
        ? 'Live broadcasts found on verified official football publisher channels. Region and embedding restrictions may still apply.'
        : 'No live broadcasts were found on the verified publisher channels right now. Check their official channels for other broadcasts.'
    };
    officialLiveVideoCache.data = result;
    officialLiveVideoCache.expiresAt = Date.now() + 30 * 60 * 1000;
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=900');
    res.json({ ...result, cached: false });
  } catch (error) {
    res.json({
      configured: true, videos: [], publishers: fallback,
      message: 'Could not check official live broadcasts just now. Please try again later.'
    });
  }
});

app.get('/api/sports/live-destinations', sportsLimiter, (_req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.json({
    destinations: [
      { name: 'FIFA+', description: 'Free live football from participating associations, selected matches and archive. Availability varies by country and competition.', url: 'https://www.fifa.com/en/watch', kind: 'Official free platform' },
      { name: 'FIFA official live streams', description: 'Open FIFA’s official live video tab to see broadcasts currently published on its channel.', url: 'https://www.youtube.com/@fifa/streams', kind: 'Official YouTube channel' },
      { name: 'UEFA official videos', description: 'Official UEFA highlights, match footage and selected live coverage.', url: 'https://www.youtube.com/@UEFA/streams', kind: 'Official YouTube channel' },
    ],
    note: 'ICEBACK does not relay or rehost these broadcasts. The official provider controls access, region restrictions and whether a match is free.'
  });
});

// Public directory for administrator-approved sports channels. Publish only streams licensed for public distribution.
app.get('/api/sports/channels', sportsLimiter, async (_req, res, next) => {
  try {
    const result = await pool.query("SELECT id,name,channel_number,category,description,logo_url,parental_rating FROM tv_channels WHERE is_published=TRUE AND category='sports' ORDER BY sort_order,channel_number NULLS LAST,name LIMIT 100");
    res.json({ channels: result.rows, note: 'Only administrator-approved sports streams are listed.' });
  } catch (e) { next(e); }
});
app.get('/api/sports/channels/:id/schedule', sportsLimiter, async (req, res, next) => {
  try {
    const result = await pool.query("SELECT p.id,p.title,p.synopsis,p.starts_at,p.ends_at,p.parental_rating FROM tv_programmes p JOIN tv_channels c ON c.id=p.channel_id WHERE p.channel_id=$1 AND c.category='sports' AND c.is_published=TRUE AND p.ends_at > NOW() - INTERVAL '2 hours' ORDER BY p.starts_at LIMIT 40", [req.params.id]);
    res.json({ programmes: result.rows });
  } catch (e) { next(e); }
});
app.get('/api/sports/channels/:id/play', sportsLimiter, async (req, res, next) => {
  try {
    const result = await pool.query("SELECT id,name,playback_url FROM tv_channels WHERE id=$1 AND category='sports' AND is_published=TRUE", [req.params.id]);
    if (!result.rowCount || !result.rows[0].playback_url) return res.status(404).json({ error: 'This sports channel has no approved live stream yet.' });
    let parsed;
    try { parsed = new URL(result.rows[0].playback_url); } catch { return res.status(502).json({ error: 'The configured stream URL is invalid.' }); }
    if (!['https:','http:'].includes(parsed.protocol)) return res.status(502).json({ error: 'The configured stream URL is not supported.' });
    res.json({ id: result.rows[0].id, title: result.rows[0].name, playbackUrl: parsed.toString() });
  } catch (e) { next(e); }
});

// API-Football data proxy. The provider key stays on the server and is never sent to browsers.
const footballCache = new Map();
async function footballRequest(endpoint, params = {}, ttlMs = 60000) {
  const apiKey = process.env.FOOTBALL_API_KEY;
  if (!apiKey) { const error = new Error('Football data is not configured. Add FOOTBALL_API_KEY in Render.'); error.status = 503; throw error; }
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && String(value).length) query.set(key, String(value));
  const url = 'https://v3.football.api-sports.io/' + endpoint + (query.size ? '?' + query.toString() : '');
  const cacheKey = endpoint + '?' + query.toString();
  const cached = footballCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  const response = await fetch(url, { headers: { 'x-apisports-key': apiKey }, signal: AbortSignal.timeout(12000) });
  if (!response.ok) { const error = new Error('Football data provider request failed.'); error.status = response.status; throw error; }
  const payload = await response.json();
  if (payload.errors && Object.keys(payload.errors).length) { const error = new Error('Football data provider returned an error.'); error.status = 502; throw error; }
  const result = Array.isArray(payload.response) ? payload.response : [];
  footballCache.set(cacheKey, { expiresAt: Date.now() + ttlMs, data: result });
  if (footballCache.size > 500) { for (const [key, item] of footballCache) if (item.expiresAt < Date.now()) footballCache.delete(key); }
  return result;
}
function footballError(res, error) {
  if (error.status === 503) return res.status(503).json({ error: error.message });
  if (error.status === 401 || error.status === 403) return res.status(502).json({ error: 'Football API key rejected or plan restricted. Check your API-Football dashboard and Render secret.' });
  if (error.status === 429) return res.status(503).json({ error: 'Football API request limit reached. Cached results will be available when possible.' });
  console.warn('Football API error:', error.status || error.name || 'unknown');
  return res.status(502).json({ error: 'Football data is temporarily unavailable.' });
}
const footballProviderStatusCache = { data: null, expiresAt: 0 };
app.get('/api/sports/provider-status', sportsLimiter, async (_req, res) => {
  const apiKey = process.env.FOOTBALL_API_KEY;
  if (!apiKey) return res.json({ configured: false, valid: false, provider: 'API-Football', message: 'Add FOOTBALL_API_KEY in Render to enable fixtures and team search.' });
  if (footballProviderStatusCache.data && footballProviderStatusCache.expiresAt > Date.now()) return res.json({ ...footballProviderStatusCache.data, cached: true });
  try {
    // API-Football documents /status as a quota-exempt account and key health check.
    const response = await fetch('https://v3.football.api-sports.io/status', {
      headers: { 'x-apisports-key': apiKey }, signal: AbortSignal.timeout(10000)
    });
    const payload = await response.json().catch(() => ({}));
    const data = payload.response || {};
    const providerErrors = payload.errors && Object.keys(payload.errors).length ? Object.values(payload.errors).join('; ') : '';
    const valid = response.ok && !providerErrors && Boolean(data.account);
    const requests = data.requests || {};
    const result = {
      configured: true, valid, provider: 'API-Football',
      requestsToday: Number.isFinite(Number(requests.current)) ? Number(requests.current) : null,
      dailyLimit: Number.isFinite(Number(requests.limit_day)) ? Number(requests.limit_day) : null,
      message: valid ? 'API-Football key verified.' : 'API-Football could not verify this key. Check the key and account plan in the provider dashboard.'
    };
    footballProviderStatusCache.data = result;
    footballProviderStatusCache.expiresAt = Date.now() + 10 * 60 * 1000;
    return res.json(result);
  } catch (_error) {
    return res.json({ configured: true, valid: null, provider: 'API-Football', message: 'The key is configured, but its health check could not reach API-Football.' });
  }
});
app.get('/api/sports/teams', sportsLimiter, async (req, res) => {
  const search = String(req.query.search || '').trim().slice(0, 60);
  if (search.length < 3) return res.status(400).json({ error: 'Enter at least 3 characters to search teams.' });
  try {
    const teams = await footballRequest('teams', { search }, 24 * 60 * 60 * 1000);
    res.json({ teams: teams.slice(0, 30).map(item => ({ id: item.team?.id, name: item.team?.name, country: item.team?.country, logo: item.team?.logo, founded: item.team?.founded, venue: item.venue?.name })).filter(item => item.id) });
  } catch (error) { footballError(res, error); }
});
app.get('/api/sports/fixtures', sportsLimiter, async (req, res) => {
  const status = String(req.query.status || 'live').toLowerCase();
  if (!['live','upcoming','ended'].includes(status)) return res.status(400).json({ error: 'Status must be live, upcoming or ended.' });
  const team = req.query.team ? String(req.query.team) : '';
  const league = req.query.league ? String(req.query.league) : '';
  if ((team && !/^\d{1,10}$/.test(team)) || (league && !/^\d{1,10}$/.test(league))) return res.status(400).json({ error: 'Team and league filters must be numeric IDs.' });
  const now = new Date();
  const day = d => d.toISOString().slice(0,10);
  const from = new Date(now), to = new Date(now);
  if (status === 'upcoming') to.setUTCDate(to.getUTCDate() + 14);
  if (status === 'ended') from.setUTCDate(from.getUTCDate() - 7);
  const params = status === 'live' ? { live: 'all', team, league, timezone: 'Africa/Harare' } : { from: day(from), to: day(to), team, league, timezone: 'Africa/Harare' };
  try {
    const fixtures = await footballRequest('fixtures', params, status === 'live' ? 20 * 60 * 1000 : status === 'upcoming' ? 60 * 60 * 1000 : 60 * 60 * 1000);
    const liveCodes = new Set(['1H','HT','2H','ET','BT','P','LIVE']);
    const endedCodes = new Set(['FT','AET','PEN','AWD','WO']);
    const selected = fixtures.filter(f => {
      const code = String(f.fixture?.status?.short || '').toUpperCase();
      if (status === 'live') return liveCodes.has(code);
      if (status === 'ended') return endedCodes.has(code);
      return !liveCodes.has(code) && !endedCodes.has(code);
    }).map(f => ({
      id: f.fixture?.id, date: f.fixture?.date, timestamp: f.fixture?.timestamp,
      status: f.fixture?.status?.short, statusLong: f.fixture?.status?.long, elapsed: f.fixture?.status?.elapsed,
      venue: f.fixture?.venue?.name, referee: f.fixture?.referee,
      league: { id: f.league?.id, name: f.league?.name, country: f.league?.country, logo: f.league?.logo, round: f.league?.round },
      teams: { home: { id: f.teams?.home?.id, name: f.teams?.home?.name, logo: f.teams?.home?.logo, winner: f.teams?.home?.winner }, away: { id: f.teams?.away?.id, name: f.teams?.away?.name, logo: f.teams?.away?.logo, winner: f.teams?.away?.winner } },
      goals: f.goals, score: f.score
    }));
    res.json({ status, fixtures: selected, updatedAt: new Date().toISOString(), source: 'API-Football' });
  } catch (error) { footballError(res, error); }
});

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

app.get('/api/tv-guide/channels', sessionOnly, async (_req, res) => {
  try {
    const result = await fetchTVGuide('/countries/ZW/channels', 'channels:ZW');
    res.json({ configured: result.configured, channels: result.data, meta: result.meta });
  } catch (error) { sendTVGuideError(res, error); }
});
app.get('/api/tv-guide/channels/:id/schedule', sessionOnly, async (req, res) => {
  const channelId = String(req.params.id || '');
  if (!/^ch_[a-z0-9]+$/i.test(channelId)) return res.status(400).json({ error: 'Invalid TV Guide channel ID.' });
  const date = String(req.query.date || '');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Date must use YYYY-MM-DD.' });
  const timeZone = 'Africa/Harare';
  const query = new URLSearchParams({ tz: timeZone });
  if (date) query.set('date', date);
  try {
    const result = await fetchTVGuide('/channels/' + encodeURIComponent(channelId) + '/schedule?' + query.toString(), 'schedule:' + channelId + ':' + (date || 'plan-default'));
    res.json({
      configured: result.configured,
      programmes: result.data.map(item => ({
        id: item.id, title: item.title, synopsis: item.descr || item.description || item.sub_title || '',
        starts_at: item.start, ends_at: item.stop, categories: item.category || [], flags: item.flags || {}
      })),
      meta: result.meta,
      planNotice: 'The TV Guide API free key returns yesterday’s listings. Current and upcoming schedules require its Live plan.'
    });
  } catch (error) { sendTVGuideError(res, error); }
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

const streamerPasswordHash = (password, salt = crypto.randomBytes(16).toString('hex')) => salt + ':' + crypto.scryptSync(password, salt, 64).toString('hex');
const streamerPasswordMatches = (password, stored) => {
  const [salt, expected] = String(stored || '').split(':');
  if (!salt || !expected) return false;
  const actual = Buffer.from(crypto.scryptSync(password, salt, 64).toString('hex'), 'hex');
  const wanted = Buffer.from(expected, 'hex');
  return actual.length === wanted.length && crypto.timingSafeEqual(actual, wanted);
};
const streamerToken = user => jwt.sign({ streamerId: user.id, purpose: 'streamer' }, process.env.SESSION_SECRET, { expiresIn: '14d' });
const streamerOnly = async (req, res, next) => {
  try {
    const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    const payload = jwt.verify(token, process.env.SESSION_SECRET);
    if (payload.purpose !== 'streamer' || !payload.streamerId) return res.status(401).json({ error: 'Please sign in to ICEBACK STREAMERS.' });
    const result = await pool.query('SELECT id, username, display_name, avatar_url, created_at FROM streamer_users WHERE id=$1 AND is_active=TRUE', [payload.streamerId]);
    if (!result.rowCount) return res.status(401).json({ error: 'Your streamer account is unavailable.' });
    req.streamer = result.rows[0];
    next();
  } catch { res.status(401).json({ error: 'Please sign in to ICEBACK STREAMERS.' }); }
};
const streamerLoginLimit = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many sign-in attempts. Please wait 15 minutes.' } });
app.post('/api/streamers/register', streamerLoginLimit, async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 254);
    const username = String(req.body?.username || '').trim().toLowerCase();
    const displayName = String(req.body?.displayName || '').trim().slice(0, 70);
    const password = String(req.body?.password || '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!/^[a-z0-9_]{3,24}$/.test(username)) return res.status(400).json({ error: 'Username must be 3–24 characters: letters, numbers or underscores.' });
    if (displayName.length < 2) return res.status(400).json({ error: 'Enter a display name.' });
    if (password.length < 10 || password.length > 128) return res.status(400).json({ error: 'Password must be at least 10 characters.' });
    const result = await pool.query('INSERT INTO streamer_users(email,username,display_name,password_hash) VALUES($1,$2,$3,$4) RETURNING id,username,display_name,avatar_url,created_at', [email, username, displayName, streamerPasswordHash(password)]);
    const user = result.rows[0];
    await pool.query('INSERT INTO streamer_presence(user_id,last_seen_at) VALUES($1,NOW()) ON CONFLICT(user_id) DO UPDATE SET last_seen_at=NOW()', [user.id]);
    res.status(201).json({ token: streamerToken(user), user, message: 'Welcome to ICEBACK STREAMERS.' });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That email or username is already registered.' });
    next(error);
  }
});
app.post('/api/streamers/login', streamerLoginLimit, async (req, res, next) => {
  try {
    const identity = String(req.body?.identity || '').trim().toLowerCase().slice(0, 254);
    const password = String(req.body?.password || '');
    const result = await pool.query('SELECT id,email,username,display_name,avatar_url,password_hash,created_at FROM streamer_users WHERE email=$1 OR username=$1 LIMIT 1', [identity]);
    const user = result.rows[0];
    if (!user || !streamerPasswordMatches(password, user.password_hash)) return res.status(401).json({ error: 'Email/username or password is incorrect.' });
    await pool.query('INSERT INTO streamer_presence(user_id,last_seen_at) VALUES($1,NOW()) ON CONFLICT(user_id) DO UPDATE SET last_seen_at=NOW()', [user.id]);
    delete user.password_hash;
    res.json({ token: streamerToken(user), user, message: 'You are signed in.' });
  } catch (error) { next(error); }
});
app.get('/api/creator/submissions', streamerOnly, async (req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id,title,content_type,category,synopsis,release_date,poster_url,trailer_url,playback_url,status,review_note,created_at,reviewed_at FROM creator_submissions WHERE creator_id=$1 ORDER BY created_at DESC LIMIT 100',
      [req.streamer.id]
    );
    res.json({ submissions: result.rows });
  } catch (error) { next(error); }
});
app.post('/api/creator/submissions', streamerOnly, async (req, res, next) => {
  try {
    const title = String(req.body?.title || '').trim().slice(0, 180);
    const contentType = String(req.body?.contentType || '').trim().toLowerCase();
    const category = String(req.body?.category || 'Zimbabwean drama').trim().slice(0, 80);
    const synopsis = String(req.body?.synopsis || '').trim().slice(0, 3000);
    const releaseDate = req.body?.releaseDate ? new Date(req.body.releaseDate) : null;
    const posterUrl = String(req.body?.posterUrl || '').trim() || null;
    const trailerUrl = String(req.body?.trailerUrl || '').trim() || null;
    const playbackUrl = String(req.body?.playbackUrl || '').trim() || null;
    const rightsConfirmed = req.body?.rightsConfirmed === true;
    const validHttps = value => { if (!value) return true; try { return new URL(value).protocol === 'https:'; } catch { return false; } };
    if (title.length < 2) return res.status(400).json({ error: 'Enter a title.' });
    if (!['movie','series','episode'].includes(contentType)) return res.status(400).json({ error: 'Choose a movie, series or episode.' });
    if (synopsis.length < 20) return res.status(400).json({ error: 'Synopsis must contain at least 20 characters.' });
    if (!releaseDate || Number.isNaN(releaseDate.getTime())) return res.status(400).json({ error: 'Enter a valid release date.' });
    if (!posterUrl) return res.status(400).json({ error: 'Add an HTTPS poster image URL.' });
    if (!playbackUrl) return res.status(400).json({ error: 'Add an HTTPS preview or playback URL for review.' });
    if (!validHttps(posterUrl) || !validHttps(trailerUrl) || !validHttps(playbackUrl)) return res.status(400).json({ error: 'Poster, trailer and playback links must use HTTPS.' });
    if (!rightsConfirmed) return res.status(400).json({ error: 'Confirm that you own or are authorised to submit and distribute this content.' });
    const result = await pool.query(
      'INSERT INTO creator_submissions(creator_id,title,content_type,category,synopsis,release_date,poster_url,trailer_url,playback_url,rights_confirmed) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,title,status,created_at',
      [req.streamer.id,title,contentType,category,synopsis,releaseDate.toISOString().slice(0,10),posterUrl,trailerUrl,playbackUrl,rightsConfirmed]
    );
    res.status(201).json({ submission: result.rows[0], message: 'Your submission is in the ICEBACK review queue.' });
  } catch (error) { next(error); }
});
app.get('/api/streamers/me', streamerOnly, async (req, res) => res.json({ user: req.streamer, streamerLabel: 'ICEBACK STREAMERS' }));
app.post('/api/streamers/heartbeat', streamerOnly, async (req, res, next) => {
  try {
    await pool.query('INSERT INTO streamer_presence(user_id,last_seen_at) VALUES($1,NOW()) ON CONFLICT(user_id) DO UPDATE SET last_seen_at=NOW()', [req.streamer.id]);
    res.json({ ok: true });
  } catch (error) { next(error); }
});


const archiveDownloadLimiter = rateLimit({ windowMs: 60_000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false });
app.get('/api/media/archive-download/:identifier', archiveDownloadLimiter, async (req, res) => {
  try {
    const identifier = String(req.params.identifier || '');
    const filename = String(req.query.file || '');
    if (!/^[a-z0-9._-]{2,120}$/i.test(identifier) || !filename || filename.length > 240 || filename.includes('..') || filename.startsWith('/') || filename.includes('\\')) return res.status(400).json({ error: 'Invalid archive item or filename.' });
    const extension = filename.split('.').pop().toLowerCase();
    if (!new Set(['mp4','webm','ogv','m4v','mp3','ogg','flac','m4a','wav']).has(extension)) return res.status(400).json({ error: 'This file type is not supported for download.' });
    const metadataResponse = await fetch('https://archive.org/metadata/' + encodeURIComponent(identifier), { signal: AbortSignal.timeout(12000) });
    if (!metadataResponse.ok) return res.status(502).json({ error: 'The original media source could not be checked.' });
    const metadata = await metadataResponse.json();
    const licence = String(metadata.metadata?.licenseurl || '');
    if (!/publicdomain|zero\/1\.0|licenses\/by\/|licenses\/by-sa\//i.test(licence)) return res.status(403).json({ error: 'This item does not have a licence ICEBACK can verify for direct downloads.' });
    const file = (metadata.files || []).find(item => item.name === filename && Number(item.size) > 0);
    if (!file) return res.status(404).json({ error: 'That file is not available in the source item.' });
    const upstreamUrl = 'https://archive.org/download/' + encodeURIComponent(identifier) + '/' + filename.split('/').map(encodeURIComponent).join('/');
    const headers = {};
    if (req.headers.range) headers.Range = req.headers.range;
    const upstream = await fetch(upstreamUrl, { headers, signal: AbortSignal.timeout(30000) });
    if (!upstream.ok && upstream.status !== 206) return res.status(502).json({ error: 'The original file could not be downloaded right now.' });
    const safeName = filename.split('/').pop().replace(/[\r\n"]/g, '_');
    res.status(upstream.status);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
    res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(safeName));
    for (const header of ['content-length','content-range','accept-ranges']) {
      const value = upstream.headers.get(header);
      if (value) res.setHeader(header, value);
    }
    if (!upstream.body) return res.end();
    for await (const chunk of upstream.body) {
      if (!res.write(chunk)) await new Promise(resolve => res.once('drain', resolve));
    }
    res.end();
  } catch (error) {
    if (!res.headersSent) res.status(502).json({ error: 'Download service is temporarily unavailable. Please try again.' });
    else res.end();
  }
});

const mediaIdPart = (value) => String(value || '').trim().slice(0, 160);
app.get('/api/media/stats', async (req, res, next) => {
  try {
    const provider = mediaIdPart(req.query.provider);
    const resourceId = mediaIdPart(req.query.resourceId);
    if (!/^[a-z0-9_-]{2,30}$/i.test(provider) || !resourceId) return res.status(400).json({ error: 'A valid media provider and item ID are required.' });
    const result = await pool.query(
      "SELECT (SELECT COUNT(*)::int FROM media_view_events WHERE provider=$1 AND resource_id=$2) AS views, (SELECT COALESCE(ROUND(AVG(rating)::numeric,1),0) FROM media_ratings WHERE provider=$1 AND resource_id=$2) AS average_rating, (SELECT COUNT(*)::int FROM media_ratings WHERE provider=$1 AND resource_id=$2) AS rating_count",
      [provider, resourceId]
    );
    res.json(result.rows[0]);
  } catch (error) { next(error); }
});
app.post('/api/media/views', sportsLimiter, async (req, res, next) => {
  try {
    const visitorId = String(req.body?.visitorId || '').trim();
    const provider = mediaIdPart(req.body?.provider);
    const resourceId = mediaIdPart(req.body?.resourceId);
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(visitorId) || !/^[a-z0-9_-]{2,30}$/i.test(provider) || !resourceId) return res.status(400).json({ error: 'A valid viewer and media item are required.' });
    await pool.query('INSERT INTO media_view_events(visitor_hash,provider,resource_id) VALUES($1,$2,$3) ON CONFLICT(visitor_hash,provider,resource_id,view_date) DO NOTHING', [hash(visitorId), provider, resourceId]);
    const result = await pool.query('SELECT COUNT(*)::int AS views FROM media_view_events WHERE provider=$1 AND resource_id=$2', [provider, resourceId]);
    res.status(202).json({ views: result.rows[0].views });
  } catch (error) { next(error); }
});
app.post('/api/media/ratings', streamerOnly, async (req, res, next) => {
  try {
    const provider = mediaIdPart(req.body?.provider);
    const resourceId = mediaIdPart(req.body?.resourceId);
    const rating = Number(req.body?.rating);
    if (!/^[a-z0-9_-]{2,30}$/i.test(provider) || !resourceId || !Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: 'Choose a rating from 1 to 5.' });
    await pool.query(
      'INSERT INTO media_ratings(user_id,provider,resource_id,rating) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,provider,resource_id) DO UPDATE SET rating=EXCLUDED.rating,updated_at=NOW()',
      [req.streamer.id, provider, resourceId, rating]
    );
    const result = await pool.query(
      "SELECT COALESCE(ROUND(AVG(rating)::numeric,1),0) AS average_rating, COUNT(*)::int AS rating_count FROM media_ratings WHERE provider=$1 AND resource_id=$2",
      [provider, resourceId]
    );
    res.json(result.rows[0]);
  } catch (error) { next(error); }
});
app.post('/api/streamers/:id/subscribe', streamerOnly, async (req, res, next) => {
  try {
    const creatorId = Number(req.params.id);
    if (!Number.isSafeInteger(creatorId) || creatorId < 1) return res.status(400).json({ error: 'Invalid creator.' });
    if (creatorId === Number(req.streamer.id)) return res.status(400).json({ error: 'You cannot subscribe to your own channel.' });
    const creator = await pool.query('SELECT id FROM streamer_users WHERE id=$1 AND is_active=TRUE', [creatorId]);
    if (!creator.rowCount) return res.status(404).json({ error: 'Creator not found.' });
    const existing = await pool.query('SELECT 1 FROM streamer_subscriptions WHERE subscriber_id=$1 AND creator_id=$2', [req.streamer.id, creatorId]);
    if (existing.rowCount) await pool.query('DELETE FROM streamer_subscriptions WHERE subscriber_id=$1 AND creator_id=$2', [req.streamer.id, creatorId]);
    else await pool.query('INSERT INTO streamer_subscriptions(subscriber_id,creator_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [req.streamer.id, creatorId]);
    const [count, own] = await Promise.all([
      pool.query('SELECT COUNT(*)::int AS subscriber_count FROM streamer_subscriptions WHERE creator_id=$1', [creatorId]),
      pool.query('SELECT 1 FROM streamer_subscriptions WHERE subscriber_id=$1 AND creator_id=$2', [req.streamer.id, creatorId])
    ]);
    res.json({ subscribed: own.rowCount > 0, subscriberCount: count.rows[0].subscriber_count });
  } catch (error) { next(error); }
});

app.get('/api/community/stats', async (_req, res, next) => {
  try {
    const result = await pool.query("SELECT (SELECT COUNT(DISTINCT visitor_hash)::int FROM website_visits) AS total_visitors, (SELECT COUNT(DISTINCT visitor_hash)::int FROM website_visits WHERE visit_date=CURRENT_DATE) AS visitors_today, (SELECT COUNT(*)::int FROM streamer_users WHERE is_active=TRUE) AS streamer_count, (SELECT COUNT(*)::int FROM streamer_presence WHERE last_seen_at > NOW() - INTERVAL '90 seconds') AS online_streamers");
    res.json(result.rows[0]);
  } catch (error) { next(error); }
});
app.post('/api/community/visit', async (req, res, next) => {
  try {
    const visitorId = String(req.body?.visitorId || '').trim();
    const page = String(req.body?.page || '/').slice(0, 160);
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(visitorId)) return res.status(400).json({ error: 'A valid anonymous visitor ID is required.' });
    await pool.query('INSERT INTO website_visits(visitor_hash,visit_date,page_path,last_seen_at,page_views) VALUES($1,CURRENT_DATE,$2,NOW(),1) ON CONFLICT(visitor_hash,visit_date,page_path) DO UPDATE SET last_seen_at=NOW(),page_views=website_visits.page_views+1', [hash(visitorId), page]);
    await pool.query("INSERT INTO platform_events(event_type,visitor_hash,page_path) VALUES('page_view',$1,$2)", [hash(visitorId), page]);
    res.status(202).json({ ok: true });
  } catch (error) { next(error); }
});

app.post('/api/analytics/event', sportsLimiter, async (req, res, next) => {
  try {
    const visitorId = String(req.body?.visitorId || '').trim();
    const eventType = String(req.body?.eventType || '');
    const page = String(req.body?.page || '/').slice(0, 160);
    const label = String(req.body?.label || '').slice(0, 180);
    if (!/^[a-zA-Z0-9_-]{16,100}$/.test(visitorId)) return res.status(400).json({ error: 'A valid anonymous visitor ID is required.' });
    if (!['media_download','apk_download','app_install'].includes(eventType)) return res.status(400).json({ error: 'Unsupported analytics event.' });
    await pool.query('INSERT INTO platform_events(event_type,visitor_hash,page_path,resource_label) VALUES($1,$2,$3,$4)', [eventType, hash(visitorId), page, label || null]);
    res.status(202).json({ ok: true });
  } catch (error) { next(error); }
});

app.get('/api/community/members', async (_req, res, next) => {
  try {
    const result = await pool.query("SELECT u.id,u.username,u.display_name,u.avatar_url,p.last_seen_at,(p.last_seen_at > NOW() - INTERVAL '90 seconds') AS is_online,(SELECT COUNT(*)::int FROM streamer_subscriptions s WHERE s.creator_id=u.id) AS subscriber_count FROM streamer_users u JOIN streamer_presence p ON p.user_id=u.id WHERE u.is_active=TRUE ORDER BY p.last_seen_at DESC LIMIT 30");
    res.json({ members: result.rows });
  } catch (error) { next(error); }
});
app.get('/api/community/posts', async (_req, res, next) => {
  try {
    const result = await pool.query('SELECT p.id,p.body,p.created_at,u.username,u.display_name,u.avatar_url,(SELECT COUNT(*)::int FROM streamer_likes l WHERE l.post_id=p.id) AS like_count,(SELECT COUNT(*)::int FROM streamer_comments c WHERE c.post_id=p.id AND c.is_visible=TRUE) AS comment_count,(SELECT COUNT(*)::int FROM streamer_shares s WHERE s.post_id=p.id) AS share_count FROM streamer_posts p JOIN streamer_users u ON u.id=p.user_id WHERE p.is_published=TRUE AND u.is_active=TRUE ORDER BY p.created_at DESC LIMIT 100');
    res.json({ posts: result.rows });
  } catch (error) { next(error); }
});
app.post('/api/community/posts', streamerOnly, async (req, res, next) => {
  try {
    const body = String(req.body?.body || '').trim();
    if (body.length < 2 || body.length > 2000) return res.status(400).json({ error: 'Posts must be between 2 and 2,000 characters.' });
    const result = await pool.query('INSERT INTO streamer_posts(user_id,body) VALUES($1,$2) RETURNING id,body,created_at', [req.streamer.id, body]);
    res.status(201).json({ post: result.rows[0] });
  } catch (error) { next(error); }
});
app.post('/api/community/posts/:id/like', streamerOnly, async (req, res, next) => {
  try {
    const postId = Number(req.params.id);
    if (!Number.isSafeInteger(postId) || postId < 1) return res.status(400).json({ error: 'Invalid post.' });
    const exists = await pool.query('SELECT id FROM streamer_likes WHERE post_id=$1 AND user_id=$2', [postId, req.streamer.id]);
    if (exists.rowCount) await pool.query('DELETE FROM streamer_likes WHERE post_id=$1 AND user_id=$2', [postId, req.streamer.id]);
    else await pool.query('INSERT INTO streamer_likes(post_id,user_id) SELECT id,$2 FROM streamer_posts WHERE id=$1 AND is_published=TRUE ON CONFLICT DO NOTHING', [postId, req.streamer.id]);
    const count = await pool.query('SELECT COUNT(*)::int AS like_count FROM streamer_likes WHERE post_id=$1', [postId]);
    res.json({ liked: !exists.rowCount && count.rowCount > 0, likeCount: count.rows[0].like_count });
  } catch (error) { next(error); }
});
app.get('/api/community/posts/:id/comments', async (req, res, next) => {
  try {
    const result = await pool.query('SELECT c.id,c.body,c.created_at,u.username,u.display_name,u.avatar_url FROM streamer_comments c JOIN streamer_users u ON u.id=c.user_id WHERE c.post_id=$1 AND c.is_visible=TRUE ORDER BY c.created_at ASC LIMIT 200', [req.params.id]);
    res.json({ comments: result.rows });
  } catch (error) { next(error); }
});
app.post('/api/community/posts/:id/comments', streamerOnly, async (req, res, next) => {
  try {
    const body = String(req.body?.body || '').trim();
    if (body.length < 1 || body.length > 1000) return res.status(400).json({ error: 'Comments must be between 1 and 1,000 characters.' });
    const result = await pool.query('INSERT INTO streamer_comments(post_id,user_id,body) SELECT id,$2,$3 FROM streamer_posts WHERE id=$1 AND is_published=TRUE RETURNING id,body,created_at', [req.params.id, req.streamer.id, body]);
    if (!result.rowCount) return res.status(404).json({ error: 'Post not found.' });
    res.status(201).json({ comment: result.rows[0] });
  } catch (error) { next(error); }
});
app.post('/api/community/posts/:id/share', streamerOnly, async (req, res, next) => {
  try {
    const result = await pool.query('INSERT INTO streamer_shares(post_id,user_id) SELECT id,$2 FROM streamer_posts WHERE id=$1 AND is_published=TRUE RETURNING id', [req.params.id, req.streamer.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Post not found.' });
    res.status(201).json({ shared: true });
  } catch (error) { next(error); }
});

app.get('/api/playback/entitlement', sessionOnly, (req, res) => res.json({ allowed: true, expiresAt: req.entitlement.expires_at }));

app.get('/api/admin/creator-submissions', adminOnly, async (_req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT s.id,s.title,s.content_type,s.category,s.synopsis,s.release_date,s.poster_url,s.trailer_url,s.playback_url,s.status,s.rights_confirmed,s.created_at,s.review_note,u.username,u.display_name,u.email FROM creator_submissions s JOIN streamer_users u ON u.id=s.creator_id ORDER BY CASE WHEN s.status=\'pending\' THEN 0 ELSE 1 END,s.created_at DESC LIMIT 300'
    );
    res.json({ submissions: result.rows });
  } catch (error) { next(error); }
});
app.patch('/api/admin/creator-submissions/:id', adminOnly, async (req, res, next) => {
  try {
    const status = String(req.body?.status || '').toLowerCase();
    const reviewNote = String(req.body?.reviewNote || '').trim().slice(0, 1000) || null;
    if (!['approved','rejected','pending'].includes(status)) return res.status(400).json({ error: 'Choose approved, rejected or pending.' });
    const result = await pool.query(
      'UPDATE creator_submissions SET status=$2,review_note=$3,reviewed_at=CASE WHEN $2=\'pending\' THEN NULL ELSE NOW() END,updated_at=NOW() WHERE id=$1 RETURNING id,status,review_note,reviewed_at',
      [req.params.id,status,reviewNote]
    );
    if (!result.rowCount) return res.status(404).json({ error: 'Creator submission not found.' });
    res.json({ submission: result.rows[0] });
  } catch (error) { next(error); }
});

app.get('/api/admin/payments/summary', adminOnly, async (_req,res,next) => {
  try {
    const result=await pool.query("SELECT COUNT(*) FILTER(WHERE status='pending')::int AS pending,COUNT(*) FILTER(WHERE status='approved')::int AS approved,COUNT(*) FILTER(WHERE status='rejected')::int AS rejected,COALESCE(SUM(amount) FILTER(WHERE status='approved'),0)::numeric(12,2) AS approved_total FROM payment_orders");
    res.json(result.rows[0]);
  } catch(error){next(error);}
});
app.get('/api/admin/payments/orders', adminOnly, async (_req,res,next) => {
  try {
    const result=await pool.query("SELECT id,customer_name,phone,method,provider_reference,package_name,amount,currency,duration_days,max_devices,access_key_id,status,admin_note,created_at,reviewed_at FROM payment_orders ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END,created_at DESC LIMIT 500");
    res.json({orders:result.rows});
  } catch(error){next(error);}
});
app.get('/api/admin/payments/settings', adminOnly, async (_req,res,next) => {
  try {
    const [settings,packages,queue]=await Promise.all([
      pool.query('SELECT ecocash_number,ecocash_account_name,onemoney_number,onemoney_account_name,currency,grace_days FROM payment_settings WHERE id=1'),
      pool.query('SELECT id,name,description,price,currency,duration_days,max_devices,is_active FROM payment_packages ORDER BY id'),
      pool.query("SELECT COUNT(*)::int AS queued FROM payment_notification_queue WHERE status='queued'")
    ]);
    res.json({settings:settings.rows[0]||{},packages:packages.rows,queuedReminders:queue.rows[0].queued});
  } catch(error){next(error);}
});
app.put('/api/admin/payments/settings', adminOnly, async (req,res,next) => {
  try {
    const ecocashNumber=String(req.body?.ecocashNumber||'').trim().slice(0,30);
    const ecocashName=String(req.body?.ecocashAccountName||'').trim().slice(0,100);
    const onemoneyNumber=String(req.body?.onemoneyNumber||'').trim().slice(0,30);
    const onemoneyName=String(req.body?.onemoneyAccountName||'').trim().slice(0,100);
    const currency=String(req.body?.currency||'USD').trim().toUpperCase();
    const graceDays=Number(req.body?.graceDays??1);
    if(!/^[A-Z]{3}$/.test(currency)) return res.status(400).json({error:'Currency must be a three-letter code.'});
    if(!Number.isInteger(graceDays)||graceDays<0||graceDays>7) return res.status(400).json({error:'Grace days must be from 0 to 7.'});
    if(ecocashNumber&&!/^[+]?[0-9]{7,15}$/.test(ecocashNumber)) return res.status(400).json({error:'Enter a valid EcoCash number.'});
    if(onemoneyNumber&&!/^[+]?[0-9]{7,15}$/.test(onemoneyNumber)) return res.status(400).json({error:'Enter a valid OneMoney number.'});
    const result=await pool.query("INSERT INTO payment_settings(id,ecocash_number,ecocash_account_name,onemoney_number,onemoney_account_name,currency,grace_days,updated_at) VALUES(1,$1,$2,$3,$4,$5,$6,NOW()) ON CONFLICT(id) DO UPDATE SET ecocash_number=EXCLUDED.ecocash_number,ecocash_account_name=EXCLUDED.ecocash_account_name,onemoney_number=EXCLUDED.onemoney_number,onemoney_account_name=EXCLUDED.onemoney_account_name,currency=EXCLUDED.currency,grace_days=EXCLUDED.grace_days,updated_at=NOW() RETURNING *",[ecocashNumber,ecocashName,onemoneyNumber,onemoneyName,currency,graceDays]);
    res.json({settings:result.rows[0]});
  } catch(error){next(error);}
});
app.post('/api/admin/payments/packages', adminOnly, async (req,res,next) => {
  try {
    const id=req.body?.id?Number(req.body.id):null;
    const name=String(req.body?.name||'').trim().slice(0,100);
    const description=String(req.body?.description||'').trim().slice(0,300)||null;
    const price=Number(req.body?.price);
    const currency=String(req.body?.currency||'USD').trim().toUpperCase();
    const durationDays=Number(req.body?.durationDays??30);
    const maxDevices=Number(req.body?.maxDevices??2);
    const active=req.body?.isActive===true;
    if(name.length<2||!Number.isFinite(price)||price<=0||price>10000000||! /^[A-Z]{3}$/.test(currency)||!Number.isInteger(durationDays)||durationDays<1||durationDays>3650||!Number.isInteger(maxDevices)||maxDevices<1||maxDevices>20) return res.status(400).json({error:'Enter a valid package name, positive price, currency, duration and device limit.'});
    const result=id
      ? await pool.query('UPDATE payment_packages SET name=$2,description=$3,price=$4,currency=$5,duration_days=$6,max_devices=$7,is_active=$8,updated_at=NOW() WHERE id=$1 RETURNING *',[id,name,description,price,currency,durationDays,maxDevices,active])
      : await pool.query('INSERT INTO payment_packages(name,description,price,currency,duration_days,max_devices,is_active) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[name,description,price,currency,durationDays,maxDevices,active]);
    if(!result.rowCount) return res.status(404).json({error:'Package not found.'});
    res.json({package:result.rows[0]});
  } catch(error){next(error);}
});
app.post('/api/admin/payments/orders/:id/approve', adminOnly, async (req,res,next) => {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const found=await client.query("SELECT * FROM payment_orders WHERE id=$1 FOR UPDATE",[req.params.id]);
    const order=found.rows[0];
    if(!order){await client.query('ROLLBACK');return res.status(404).json({error:'Payment order not found.'});}
    if(order.status!=='pending'){await client.query('ROLLBACK');return res.status(409).json({error:'This payment has already been reviewed.'});}
    let keyId=order.access_key_id, code=null, expiry;
    if(keyId){
      const key=await client.query("SELECT id,status,expires_at FROM access_keys WHERE id=$1 FOR UPDATE",[keyId]);
      if(!key.rowCount||key.rows[0].status==='revoked'){await client.query('ROLLBACK');return res.status(409).json({error:'The linked access key is missing or revoked. Reject this order or contact support.'});}
      const update=await client.query("UPDATE access_keys SET status='active',expires_at=GREATEST(COALESCE(expires_at,NOW()),NOW()) + ($2 * INTERVAL '1 day'),customer_name=$3,customer_phone=$4 WHERE id=$1 RETURNING expires_at",[keyId,order.duration_days,order.customer_name,order.phone]);
      expiry=update.rows[0].expires_at;
    } else {
      code='ICE-'+crypto.randomBytes(6).toString('hex').toUpperCase().match(/.{1,4}/g).join('-');
      const created=await client.query("INSERT INTO access_keys(code_hash,label,expires_at,max_devices,customer_name,customer_phone) VALUES($1,$2,NOW()+($3 * INTERVAL '1 day'),$4,$5,$6) RETURNING id,expires_at",[hash(code),order.customer_name+' / '+order.package_name,order.duration_days,order.max_devices,order.customer_name,order.phone]);
      keyId=created.rows[0].id; expiry=created.rows[0].expires_at;
    }
    await client.query("UPDATE payment_orders SET status='approved',access_key_id=$2,admin_note=$3,reviewed_at=NOW(),reviewed_by='admin' WHERE id=$1",[order.id,keyId,String(req.body?.adminNote||'').trim().slice(0,500)||null]);
    await client.query("INSERT INTO admin_audit_logs(action,target_type,target_id,details) VALUES('payment_approved','payment_order',$1,$2::jsonb)",[String(order.id),JSON.stringify({method:order.method,amount:order.amount,currency:order.currency,accessKeyId:keyId})]);
    await client.query('COMMIT');
    res.json({approved:true,accessKey:code,accessKeyId:keyId,expiresAt:expiry,message:code?'Payment approved. Copy the new access key now; it is shown only once.':'Renewal approved and the existing access key has been extended.'});
  } catch(error){await client.query('ROLLBACK').catch(()=>{});next(error);}
  finally{client.release();}
});
app.post('/api/admin/payments/orders/:id/reject', adminOnly, async (req,res,next) => {
  try {
    const note=String(req.body?.adminNote||'').trim().slice(0,500);
    if(!note) return res.status(400).json({error:'Enter a reason for rejecting this payment.'});
    const result=await pool.query("UPDATE payment_orders SET status='rejected',admin_note=$2,reviewed_at=NOW(),reviewed_by='admin' WHERE id=$1 AND status='pending' RETURNING id,status,admin_note",[req.params.id,note]);
    if(!result.rowCount) return res.status(409).json({error:'Payment not found or already reviewed.'});
    res.json({order:result.rows[0]});
  } catch(error){next(error);}
});

app.get('/api/admin/visitor-stats', adminOnly, async (_req,res,next) => {
  try {
    const totals = await pool.query(`SELECT
      (SELECT COUNT(DISTINCT visitor_hash)::int FROM website_visits) AS total_visitors,
      (SELECT COUNT(DISTINCT visitor_hash)::int FROM website_visits WHERE visit_date=CURRENT_DATE) AS visitors_today,
      (SELECT COALESCE(SUM(page_views),0)::int FROM website_visits) AS total_page_views,
      (SELECT COUNT(*)::int FROM website_visits WHERE last_seen_at > NOW()-INTERVAL '5 minutes') AS recent_browser_pages,
      (SELECT COUNT(*)::int FROM platform_events WHERE event_type IN ('media_download','apk_download') AND created_at::date=CURRENT_DATE) AS downloads_today,
      (SELECT COUNT(*)::int FROM platform_events WHERE event_type IN ('media_download','apk_download')) AS total_downloads,
      (SELECT COUNT(*)::int FROM platform_events WHERE event_type='app_install' AND created_at::date=CURRENT_DATE) AS installs_today`);
    const daily = await pool.query(`SELECT days.day::date AS day,
      COALESCE(v.views,0)::int AS views,
      COALESCE(v.visitors,0)::int AS visitors,
      COALESCE(d.downloads,0)::int AS downloads,
      COALESCE(d.installs,0)::int AS installs
      FROM generate_series(CURRENT_DATE-29,CURRENT_DATE,INTERVAL '1 day') AS days(day)
      LEFT JOIN (SELECT visit_date, SUM(page_views) AS views, COUNT(DISTINCT visitor_hash) AS visitors FROM website_visits WHERE visit_date >= CURRENT_DATE-29 GROUP BY visit_date) v ON v.visit_date=days.day::date
      LEFT JOIN (SELECT created_at::date AS day, COUNT(*) FILTER (WHERE event_type IN ('media_download','apk_download')) AS downloads, COUNT(*) FILTER (WHERE event_type='app_install') AS installs FROM platform_events WHERE created_at >= CURRENT_DATE-29 GROUP BY created_at::date) d ON d.day=days.day::date
      ORDER BY days.day`);
    res.json({ ...totals.rows[0], daily: daily.rows });
  } catch(error){next(error);}
});
app.get('/api/admin/verify', adminOnly, (_req, res) => res.json({ admin: true }));
app.get('/api/admin/overview', adminOnly, async (_req, res, next) => {
  try {
    const result = await pool.query(`SELECT
      COUNT(*)::int AS total_keys,
      COUNT(*) FILTER (WHERE status = 'active' AND (expires_at IS NULL OR expires_at > NOW() - (COALESCE((SELECT grace_days FROM payment_settings WHERE id=1),1) * INTERVAL '1 day')))::int AS active_keys,
      COUNT(*) FILTER (WHERE status = 'revoked' OR (expires_at IS NOT NULL AND expires_at <= NOW() - (COALESCE((SELECT grace_days FROM payment_settings WHERE id=1),1) * INTERVAL '1 day')))::int AS inactive_keys,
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
  if (FREE_LAUNCH_MODE) return res.status(410).json({ error: 'New VIP/access keys are disabled during the free launch.' });
  try {
    const label = String(req.body?.label || '').trim().slice(0, 100);
    const maxDevices = Number(req.body?.maxDevices ?? 2);
    const days = req.body?.expiresInDays === undefined ? 30 : (req.body?.expiresInDays === null || req.body?.expiresInDays === '' ? null : Number(req.body.expiresInDays));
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
