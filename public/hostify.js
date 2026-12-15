(() => {
  const root = document.querySelector('#hostify-grid');
  const status = document.querySelector('#hostify-status');
  if (!root || !status) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pick = (item, keys) => {
    for (const key of keys) if (item && item[key] != null && item[key] !== '') return item[key];
    return '';
  };
  function findItems(payload) {
    const candidates = [payload?.movies, payload?.results, payload?.items, payload?.titles, payload?.data?.movies, payload?.data?.results, payload?.data?.items, payload?.data?.titles, payload?.data];
    for (const value of candidates) if (Array.isArray(value)) return value;
    if (Array.isArray(payload)) return payload;
    if (payload && typeof payload === 'object') {
      for (const value of Object.values(payload)) if (Array.isArray(value) && value.length) return value;
    }
    return [];
  }
  function card(item) {
    const title = pick(item, ['title','name','movie_title','original_title']) || 'Untitled';
    const poster = pick(item, ['poster','poster_url','poster_path','image','image_url','thumbnail','thumbnail_url','cover']);
    const image = typeof poster === 'string' && /^https:\/\//i.test(poster) ? '<img loading="lazy" src="' + esc(poster) + '" alt="' + esc(title) + '">' : '<div class="cinema-art-placeholder">ICEBACK</div>';
    const year = pick(item, ['year','release_year','release_date']);
    const description = pick(item, ['overview','description','plot','synopsis']);
    const link = pick(item, ['url','link','details_url']);
    return '<article class="cinema-card">' + image + '<div class="cinema-card-body"><h3>' + esc(title) + '</h3><p>' + esc(year) + '</p>' + (description ? '<p>' + esc(String(description).slice(0,150)) + '</p>' : '') + (typeof link === 'string' && /^https:\/\//i.test(link) ? '<a href="' + esc(link) + '" target="_blank" rel="noopener noreferrer">View title ↗</a>' : '<span class="muted">Catalogue listing</span>') + '</div></article>';
  }
  async function load() {
    status.textContent = 'Loading Hostify Cinema catalogue…';
    root.innerHTML = '<div class="cinema-empty">Connecting to Hostify…</div>';
    try {
      const response = await fetch('/api/hostify/home');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Hostify Cinema is unavailable.');
      const items = findItems(result.data);
      if (!items.length) {
        status.textContent = 'Hostify connected, but its home response needs field mapping.';
        root.innerHTML = '<div class="cinema-empty">Hostify responded successfully. Its catalogue structure does not yet expose a recognised movie list. The API connection is active; the response format needs mapping.</div>';
        return;
      }
      root.innerHTML = items.slice(0, 24).map(card).join('');
      status.textContent = 'Connected to Hostify Cinema · ' + items.length + ' catalogue entries returned.';
    } catch (error) {
      status.textContent = error.message;
      root.innerHTML = '<div class="cinema-empty">' + esc(error.message) + '</div>';
    }
  }
  load();
})();
