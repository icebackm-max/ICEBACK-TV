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
    const link = '';
    return '<article class="cinema-card">' + image + '<div class="cinema-card-body"><h3>' + esc(title) + '</h3><p>' + esc(year) + '</p>' + (description ? '<p>' + esc(String(description).slice(0,150)) + '</p>' : '') + '<span class="muted">ICEBACK catalogue</span>' + '</div></article>';
  }
  async function load() {
    status.textContent = 'Loading featured titles…';
    root.innerHTML = '<div class="cinema-empty">Loading ICEBACK picks…</div>';
    try {
      const response = await fetch('/api/hostify/home');
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Hostify Cinema is unavailable.');
      const items = findItems(result.data);
      if (!items.length) {
        status.textContent = 'Featured titles are being prepared.';
        root.innerHTML = '<div class="cinema-empty">Featured titles are temporarily unavailable. Please check back soon.</div>';
        return;
      }
      root.innerHTML = items.slice(0, 24).map(card).join('');
      status.textContent = items.length + ' featured titles';
    } catch (error) {
      status.textContent = 'Featured titles are temporarily unavailable.';
      root.innerHTML = '<div class="cinema-empty">ICEBACK could not load featured titles. Please try again later.</div>';
    }
  }
  load();
})();
