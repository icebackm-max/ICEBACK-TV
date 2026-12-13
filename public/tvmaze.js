'use strict';
const $ = selector => document.querySelector(selector);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const stripHtml = value => String(value || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const status = $('#tv-status'), results = $('#tv-results'), detail = $('#tv-detail');
function renderShows(shows) {
  results.innerHTML = shows.map(show => {
    const image = show.image ? '<img loading="lazy" src="' + escapeHtml(show.image) + '" alt="' + escapeHtml(show.name) + ' poster">' : '<div class="tv-no-image">TV</div>';
    const meta = [show.premiered ? show.premiered.slice(0,4) : '', show.type, show.status].filter(Boolean).join(' · ');
    return '<article class="tv-card">' + image + '<div class="tv-card-body"><h3>' + escapeHtml(show.name) + '</h3><p>' + escapeHtml(meta || show.language || 'TV show') + '</p><p>' + escapeHtml(show.genres.slice(0,3).join(' · ')) + '</p><button type="button" data-show-id="' + Number(show.id) + '">Episodes & details</button> <a href="' + escapeHtml(show.url) + '" target="_blank" rel="noopener noreferrer">TVmaze ↗</a></div></article>';
  }).join('');
}
$('#tv-search').addEventListener('submit', async event => {
  event.preventDefault();
  const query = $('#tv-query').value.trim();
  if (query.length < 2) return;
  status.textContent = 'Searching TVmaze…';
  results.innerHTML = '';
  detail.hidden = true;
  try {
    const response = await fetch('/api/tvmaze/search?q=' + encodeURIComponent(query), {headers:{Accept:'application/json'}});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'TV search is unavailable.');
    renderShows(data.results || []);
    status.textContent = (data.results || []).length + ' TV show results.';
    if (!(data.results || []).length) status.textContent = 'No shows found. Try another title.';
  } catch (error) { status.textContent = error.message; }
});
results.addEventListener('click', async event => {
  const button = event.target.closest('[data-show-id]');
  if (!button) return;
  const id = button.dataset.showId;
  detail.hidden = false;
  detail.innerHTML = '<p>Loading show details and episode guide…</p>';
  detail.scrollIntoView({behavior:'smooth',block:'start'});
  try {
    const response = await fetch('/api/tvmaze/shows/' + encodeURIComponent(id), {headers:{Accept:'application/json'}});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Show details are unavailable.');
    const show = data.show, episodes = data.episodes || [];
    const image = show.image ? '<img src="' + escapeHtml(show.image) + '" alt="' + escapeHtml(show.name) + ' poster">' : '';
    const schedule = [show.network, show.schedule?.days?.join(', '), show.schedule?.time].filter(Boolean).join(' · ');
    detail.innerHTML = '<div class="tv-detail-head">' + image + '<div><h2>' + escapeHtml(show.name) + '</h2><p>' + escapeHtml([show.type,show.language,show.status,show.premiered].filter(Boolean).join(' · ')) + '</p><p>' + escapeHtml(show.genres.join(' · ')) + '</p><p>' + escapeHtml(stripHtml(show.summary) || 'No show description is available.') + '</p>' + (schedule ? '<p>' + escapeHtml(schedule) + '</p>' : '') + '<a href="' + escapeHtml(show.url) + '" target="_blank" rel="noopener noreferrer">Open TVmaze show page ↗</a>' + (show.officialSite ? ' · <a href="' + escapeHtml(show.officialSite) + '" target="_blank" rel="noopener noreferrer">Official site ↗</a>' : '') + '</div></div><h3>Episode guide (' + episodes.length + ')</h3><div class="tv-episodes">' + (episodes.length ? episodes.map(ep => '<article class="tv-episode"><b>S' + escapeHtml(String(ep.season).padStart(2,'0')) + ' E' + escapeHtml(String(ep.number ?? '—').padStart(2,'0')) + ' · ' + escapeHtml(ep.name) + '</b><small>' + escapeHtml([ep.airdate,ep.airtime,ep.runtime ? ep.runtime + ' min' : ''].filter(Boolean).join(' · ') || 'Air date not listed') + '</small><p>' + escapeHtml(stripHtml(ep.summary) || 'No episode summary available.') + '</p></article>').join('') : '<p>No episode list is currently available.</p>') + '</div>';
  } catch (error) { detail.innerHTML = '<p>' + escapeHtml(error.message) + '</p>'; }
});
