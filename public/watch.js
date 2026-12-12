const token = localStorage.getItem('iceback-session');
const detail = document.querySelector('#member-detail');
const errorBox = document.querySelector('#member-error');
const grid = document.querySelector('#catalogue-grid');
const searchInput = document.querySelector('#catalogue-search');
const playerDialog = document.querySelector('#player-dialog');
const video = document.querySelector('#stream-player');
let activeFilter = 'all';
let hlsInstance = null;
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
async function memberApi(url) {
  const response = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
async function loadCatalogue() {
  if (!token) return;
  grid.innerHTML = '<p class="muted">Loading catalogue…</p>';
  try {
    const params = new URLSearchParams();
    if (activeFilter !== 'all') params.set('type', activeFilter);
    if (searchInput.value.trim()) params.set('search', searchInput.value.trim());
    const data = await memberApi('/api/catalogue?' + params.toString());
    grid.innerHTML = data.items.map(item => {
      const poster = item.poster_url ? '<img src="' + escapeHtml(item.poster_url) + '" alt="' + escapeHtml(item.title) + '" loading="lazy">' : '<div class="title-art">ICEBACK</div>';
      return '<article class="title-card">' + poster + '<h3>' + escapeHtml(item.title) + '</h3><p>' + escapeHtml([item.content_type, item.category, item.release_year].filter(Boolean).join(' · ')) + '</p><button class="btn btn-primary" data-play="' + item.id + '">▶ Watch</button></article>';
    }).join('') || '<p class="muted">No titles found yet. Check back soon.</p>';
  } catch (error) { grid.innerHTML = '<p class="member-error">' + escapeHtml(error.message) + '</p>'; }
}
async function playTitle(id) {
  try {
    const data = await memberApi('/api/catalogue/' + encodeURIComponent(id) + '/play');
    document.querySelector('#player-title').textContent = data.title;
    document.querySelector('#player-message').textContent = 'Connecting to your stream…';
    playerDialog.showModal();
    if (hlsInstance) { hlsInstance.destroy(); hlsInstance = null; }
    video.pause(); video.removeAttribute('src'); video.load();
    const url = data.playbackUrl;
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url;
    } else if (window.Hls && Hls.isSupported() && /\.m3u8(?:$|\?)/i.test(url)) {
      hlsInstance = new Hls();
      hlsInstance.loadSource(url);
      hlsInstance.attachMedia(video);
      hlsInstance.on(Hls.Events.ERROR, (_event, info) => {
        if (info.fatal) document.querySelector('#player-message').textContent = 'Stream could not be played. Check the provider URL and CORS settings.';
      });
    } else {
      video.src = url;
    }
    video.play().then(() => { document.querySelector('#player-message').textContent = ''; }).catch(() => {
      document.querySelector('#player-message').textContent = 'Press play to start. If this is an HLS stream, the provider must allow secure cross-origin playback.';
    });
  } catch (error) { alert(error.message); }
}
if (!token) {
  window.location.replace('/');
} else {
  memberApi('/api/keys/status')
    .then(data => {
      detail.textContent = data.expiresAt
        ? 'Your pass is active until ' + new Date(data.expiresAt).toLocaleString() + '. This device is registered.'
        : 'Your pass has no expiry date. This device is registered.';
      loadCatalogue();
    })
    .catch(error => {
      localStorage.removeItem('iceback-session');
      errorBox.textContent = error.message + ' Please return home and activate a valid key.';
      setTimeout(() => window.location.replace('/'), 2500);
    });
}
searchInput.addEventListener('input', () => { clearTimeout(searchInput._timer); searchInput._timer = setTimeout(loadCatalogue, 250); });
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('[data-filter]').forEach(item => item.classList.toggle('active', item === button));
  activeFilter = button.dataset.filter;
  loadCatalogue();
}));
grid.addEventListener('click', event => { const button = event.target.closest('[data-play]'); if (button) playTitle(button.dataset.play); });
document.querySelector('#player-close').addEventListener('click', () => playerDialog.close());
playerDialog.addEventListener('close', () => { video.pause(); video.removeAttribute('src'); video.load(); if (hlsInstance) { hlsInstance.destroy(); hlsInstance = null; } });
document.querySelector('#member-logout').addEventListener('click', () => {
  localStorage.removeItem('iceback-session');
  window.location.replace('/');
});
