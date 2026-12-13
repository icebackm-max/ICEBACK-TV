(() => {
  const key = 'iceback-visitor-id';
  let visitorId = localStorage.getItem(key);
  if (!visitorId) {
    visitorId = (crypto.randomUUID ? crypto.randomUUID() : 'v-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
    localStorage.setItem(key, visitorId);
  }
  window.icebackTrackEvent = (eventType, label = '') => fetch('/api/analytics/event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visitorId, eventType, label, page: location.pathname || '/' }), keepalive: true }).catch(() => {});\n  // Do not count visits to the private admin control room.
  if (!location.pathname.startsWith('/admin')) {
    fetch('/api/community/visit', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId, page: location.pathname || '/' }), keepalive: true
    }).catch(() => {}).finally(() => loadVisitorCount());
  }
  function loadVisitorCount() {
    const count = document.querySelector('#visitor-count');
    if (!count) return;
    fetch('/api/community/stats').then(r => r.json()).then(data => {
      count.textContent = Number(data.total_visitors || 0).toLocaleString();
    }).catch(() => { count.textContent = '—'; });
  }
  if (location.pathname.startsWith('/admin')) loadVisitorCount();
})();
