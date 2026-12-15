(() => {
  const $ = (selector) => document.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const form = $('#watchmode-form');
  if (!form) return;
  const status = $('#watchmode-status');
  const resultsNode = $('#watchmode-results');
  const sourcesNode = $('#watchmode-sources');
  let titles = [];
  const region = () => $('#watchmode-region').value;
  function message(text) { status.textContent = text; }
  function renderTitles(items) {
    titles = items;
    resultsNode.innerHTML = items.length ? items.map((item, index) =>
      '<article class="series-card watchmode-card"><div class="series-placeholder">ICEBACK</div><div><h3>' + esc(item.name) + '</h3><p>' + esc([item.year, item.type?.replaceAll('_',' ')].filter(Boolean).join(' · ')) + '</p><button type="button" data-watchmode-index="' + index + '">Check providers</button></div></article>'
    ).join('') : '<div class="cinema-empty">No matching titles were returned. Try another spelling or title.</div>';
  }
  async function search(query) {
    sourcesNode.innerHTML = '';
    resultsNode.innerHTML = '';
    message('Searching the ICEBACK catalogue…');
    try {
      const response = await fetch('/api/watchmode/search?q=' + encodeURIComponent(query) + '&region=' + encodeURIComponent(region()));
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Watchmode search is unavailable.');
      renderTitles(data.results || []);
      message(data.results?.length ? 'Choose a title to see available viewing options in ' + region() + '.' : 'No matching titles found.');
    } catch (error) { message(error.message); }
  }
  async function sources(item) {
    sourcesNode.innerHTML = '<div class="cinema-empty">Checking viewing options…</div>';
    try {
      const response = await fetch('/api/watchmode/title/' + encodeURIComponent(item.id) + '/sources?region=' + encodeURIComponent(region()));
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load viewing options.');
      const providers = data.sources || [];
      sourcesNode.innerHTML = '<div class="cinema-heading"><div><small>VIEWING OPTIONS</small><h3>' + esc(item.name) + '</h3><p>Country: ' + esc(region()) + '</p></div></div>' +
        (providers.length ? providers.map(source => {
          const url = [source.web_url, source.android_url, source.ios_url].find(value => typeof value === 'string' && /^https:\/\//i.test(value));
          const type = ({sub:'Subscription',free:'Free / ad-supported',tve:'TV provider',purchase:'Rent / buy'})[source.type] || 'Viewing option';
          return '<article class="series-card"><div class="series-placeholder">▶</div><div><h3>' + esc(source.name) + '</h3><p>' + esc(type) + (source.price ? ' · ' + esc(source.price) : '') + '</p>' + (url ? '<a class="btn btn-outline" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Open provider ↗</a>' : '<span class="muted">No viewing link supplied</span>') + '</div></article>';
        }).join('') : '<div class="cinema-empty">Watchmode returned no provider options for this title and country. This does not prove that no legal viewing option exists.</div>');
    } catch (error) { sourcesNode.innerHTML = '<div class="cinema-empty">' + esc(error.message) + '</div>'; }
  }
  form.addEventListener('submit', (event) => { event.preventDefault(); const query = $('#watchmode-query').value.trim(); if (query.length >= 2) search(query); });
  resultsNode.addEventListener('click', (event) => {
    const button = event.target.closest('[data-watchmode-index]');
    if (!button) return;
    const item = titles[Number(button.dataset.watchmodeIndex)];
    if (item) sources(item);
  });
  $('#watchmode-region').addEventListener('change', () => {
    sourcesNode.innerHTML = '';
    if ($('#watchmode-query').value.trim().length >= 2) search($('#watchmode-query').value.trim());
  });
})();