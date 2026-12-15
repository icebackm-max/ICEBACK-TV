const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const cache = new Map();

module.exports = function registerWatchmodeRoutes(app) {
  function readCache(key) {
    const value = cache.get(key);
    if (!value) return null;
    if (value.expiresAt <= Date.now()) { cache.delete(key); return null; }
    return value.data;
  }
  function writeCache(key, data) {
    cache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
    if (cache.size > 300) {
      for (const [cacheKey, value] of cache) if (value.expiresAt <= Date.now()) cache.delete(cacheKey);
      while (cache.size > 300) cache.delete(cache.keys().next().value);
    }
  }
  async function watchmode(path, params = {}) {
    const apiKey = process.env.WATCHMODE_API_KEY;
    if (!apiKey) {
      const error = new Error('Watchmode is not configured. Add WATCHMODE_API_KEY to the Render environment.');
      error.status = 503;
      throw error;
    }
    const url = new URL('https://api.watchmode.com/v1' + path);
    for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    const response = await fetch(url, {
      headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(response.status === 401 ? 'Watchmode rejected the API key. Check WATCHMODE_API_KEY in Render.' :
        response.status === 429 ? 'Watchmode rate limit or monthly credit allowance reached. Please try again later.' :
        payload.statusMessage || payload.errorMessage || 'Watchmode could not complete this request.');
      error.status = response.status === 401 ? 502 : response.status === 429 ? 429 : 502;
      throw error;
    }
    return payload;
  }
  function validRegion(value) {
    const region = String(value || 'ZW').trim().toUpperCase();
    return /^[A-Z]{2}$/.test(region) ? region : null;
  }
  app.get('/api/watchmode/search', async (req, res) => {
    const query = String(req.query.q || '').trim().slice(0, 100);
    const region = validRegion(req.query.region);
    if (query.length < 2) return res.status(400).json({ error: 'Enter at least two characters to search.' });
    if (!region) return res.status(400).json({ error: 'Use a two-letter country code.' });
    const key = 'search:' + region + ':' + query.toLowerCase();
    const cached = readCache(key);
    if (cached) return res.json({ configured: true, cached: true, results: cached });
    try {
      const payload = await watchmode('/search/', { search_field: 'name', search_value: query, types: 'movie,tv_series,tv_miniseries,tv_special,tv_movie,short_film' });
      const results = (payload.title_results || []).slice(0, 15).map(item => ({
        id: item.id, name: item.name || 'Untitled', type: item.type || 'title', year: item.year || null,
        tmdbId: item.tmdb_id || null, tmdbType: item.tmdb_type || null
      })).filter(item => Number.isInteger(Number(item.id)));
      writeCache(key, results);
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
      res.json({ configured: true, cached: false, results, region });
    } catch (error) { res.status(error.status || 502).json({ error: error.message || 'Watchmode search failed.' }); }
  });
  app.get('/api/watchmode/title/:id/sources', async (req, res) => {
    const id = String(req.params.id || '');
    const region = validRegion(req.query.region);
    if (!/^\d{1,12}$/.test(id)) return res.status(400).json({ error: 'Invalid Watchmode title ID.' });
    if (!region) return res.status(400).json({ error: 'Use a two-letter country code.' });
    const key = 'sources:' + region + ':' + id;
    const cached = readCache(key);
    if (cached) return res.json({ configured: true, cached: true, sources: cached, region });
    try {
      const payload = await watchmode('/title/' + id + '/sources/', { regions: region });
      const sources = (Array.isArray(payload) ? payload : []).filter(item => !item.region || item.region.toUpperCase() === region).map(item => ({
        source_id: item.source_id, name: item.name || 'Streaming provider', type: item.type || '',
        region: item.region || region, web_url: item.web_url || null, android_url: item.android_url || null,
        ios_url: item.ios_url || null, price: item.price || null, format: item.format || null
      }));
      writeCache(key, sources);
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
      res.json({ configured: true, cached: false, sources, region });
    } catch (error) { res.status(error.status || 502).json({ error: error.message || 'Could not load provider availability.' }); }
  });
};
