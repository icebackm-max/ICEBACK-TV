const CACHE_TTL_MS = 5 * 60 * 1000;
let homeCache = { data: null, expiresAt: 0 };

module.exports = function registerHostifyRoutes(app) {
  app.get('/api/hostify/home', async (_req, res) => {
    const apiKey = process.env.HOSTIFY_API_KEY;
    if (!apiKey) return res.status(503).json({ error: 'Hostify Cinema is not configured. Add HOSTIFY_API_KEY in Render.' });
    if (homeCache.data && homeCache.expiresAt > Date.now()) {
      return res.json({ configured: true, cached: true, data: homeCache.data });
    }
    try {
      const response = await fetch('https://apis.top.co.zw/v1/movies?action=home', {
        method: 'GET',
        headers: { 'x-api-key': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(15000)
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const status = response.status === 401 || response.status === 403 ? 502 : response.status === 429 ? 429 : 502;
        const message = response.status === 401 || response.status === 403
          ? 'Hostify rejected the API key. Check HOSTIFY_API_KEY in Render.'
          : response.status === 429 ? 'Hostify rate limit reached. Please try again later.'
          : 'Hostify Cinema is temporarily unavailable.';
        return res.status(status).json({ error: message });
      }
      if (payload === null) return res.status(502).json({ error: 'Hostify returned an unreadable response.' });
      homeCache = { data: payload, expiresAt: Date.now() + CACHE_TTL_MS };
      res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=300');
      return res.json({ configured: true, cached: false, data: payload });
    } catch (error) {
      console.error('Hostify Cinema request failed:', error.message);
      return res.status(502).json({ error: 'Could not reach Hostify Cinema. Please try again.' });
    }
  });
};
