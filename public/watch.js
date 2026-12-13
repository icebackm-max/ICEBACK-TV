const token = localStorage.getItem('iceback-session');
const welcomeVoiceButton = document.querySelector('#member-welcome-voice');
const welcomeVoiceMessage = document.querySelector('#welcome-voice-message');
const memberWelcomeVoiceMessage = document.querySelector('#member-welcome-voice-message');
function findFemaleEnglishVoice() {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const english = voices.filter(voice => /^en([_-]|$)/i.test(voice.lang));
  const femaleHints = /female|woman|zira|samantha|victoria|karen|susan|hazel|aria|jenny|libby|sonia|google uk english female/i;
  return english.find(voice => femaleHints.test(voice.name)) || english.find(voice => /google.*english/i.test(voice.name)) || null;
}
function speakMemberWelcome() {
  if (!('speechSynthesis' in window)) {
    if (welcomeVoiceMessage) welcomeVoiceMessage.textContent='Voice playback is not supported in this browser. You can still enjoy ICEBACK TV.';
    if (memberWelcomeVoiceMessage) memberWelcomeVoiceMessage.textContent='Voice playback is not supported in this browser.';
    return;
  }
  window.speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance('Welcome to ICEBACK STREAMERS. Your entertainment starts now. Explore movies, series and live television, discover local stories, and enjoy your time with ICEBACK. Welcome!');
  speech.lang='en-US'; speech.rate=0.92; speech.pitch=1.12;
  const preferredVoice=findFemaleEnglishVoice();
  if (preferredVoice) speech.voice=preferredVoice;
  window.speechSynthesis.speak(speech);
  const voiceStatus=preferredVoice ? 'Playing your ICEBACK welcome.' : 'Playing your welcome using the best available English voice on this device.';
  if (welcomeVoiceMessage) welcomeVoiceMessage.textContent=voiceStatus;
  if (memberWelcomeVoiceMessage) memberWelcomeVoiceMessage.textContent=voiceStatus;
}
welcomeVoiceButton?.addEventListener('click',speakMemberWelcome);
document.querySelector('#welcome-voice-replay')?.addEventListener('click',speakMemberWelcome);
document.querySelector('#go-home-channels')?.addEventListener('click',() => {
  document.querySelector('#first-welcome')?.classList.remove('visible');
  speakMemberWelcome();
  document.querySelector('#channel-library')?.scrollIntoView({behavior:'smooth',block:'start'});
});
if(new URLSearchParams(location.search).get('welcome')==='1') document.querySelector('#first-welcome')?.classList.add('visible');
const detail = document.querySelector('#member-detail');
const errorBox = document.querySelector('#member-error');
const grid = document.querySelector('#catalogue-grid');
const searchInput = document.querySelector('#catalogue-search');
const playerDialog = document.querySelector('#player-dialog');
const video = document.querySelector('#stream-player');
let activeFilter = 'all';
let activeChannelCategory = 'all';
let kidsMode = false;
let hlsInstance = null;
let qualityMode = localStorage.getItem('iceback-quality-mode') || 'auto';
const qualitySelect = document.querySelector('#quality-mode');
if (qualitySelect) qualitySelect.value = qualityMode;
function applyQualityMode() {
  if (!hlsInstance || !hlsInstance.levels?.length) return;
  const levels = hlsInstance.levels;
  if (qualityMode === 'auto') { hlsInstance.autoLevelCapping = -1; hlsInstance.currentLevel = -1; return; }
  const maxHeight = qualityMode === 'saver' ? 480 : 1080;
  let cap = -1;
  levels.forEach((level,index) => { if ((level.height || 0) <= maxHeight && (cap < 0 || level.height >= levels[cap].height)) cap=index; });
  if (cap < 0) cap = 0;
  hlsInstance.autoLevelCapping = cap;
  hlsInstance.currentLevel = -1;
}
qualitySelect?.addEventListener('change', () => {
  qualityMode = qualitySelect.value; localStorage.setItem('iceback-quality-mode',qualityMode); applyQualityMode();
  document.querySelector('#player-message').textContent = qualityMode==='saver'?'Data saver selected. Stream quality depends on the provider.':qualityMode==='hd'?'HD selected (up to 1080p where available).':'Automatic quality selected.';
});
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
      hlsInstance = new Hls({ capLevelToPlayerSize: true, maxBufferLength: qualityMode==='saver' ? 12 : 30, startLevel: -1 });
      hlsInstance.on(Hls.Events.MANIFEST_PARSED, applyQualityMode);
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
async function loadChannels() {
  const channelGrid = document.querySelector('#channel-grid');
  if (!token) return;
  channelGrid.innerHTML = '<p class="muted">Loading ICEBACK channels and Zimbabwe TV listings…</p>';
  const params = new URLSearchParams();
  if (activeChannelCategory !== 'all') params.set('category', activeChannelCategory);
  if (kidsMode) params.set('kids', 'true');
  const [localResult, guideResult] = await Promise.allSettled([
    memberApi('/api/channels?' + params.toString()),
    memberApi('/api/tv-guide/channels?country=ZW')
  ]);
  const localChannels = localResult.status === 'fulfilled' ? localResult.value.channels || [] : [];
  const guideChannels = guideResult.status === 'fulfilled' ? guideResult.value.channels || [] : [];
  const localHtml = localChannels.map(channel => {
    const logo = channel.logo_url ? '<img src="' + escapeHtml(channel.logo_url) + '" alt="' + escapeHtml(channel.name) + '">' : escapeHtml(channel.name.slice(0,2).toUpperCase());
    return '<article class="channel-card"><div class="channel-live-tag">ICEBACK STREAM</div><div class="channel-logo">' + logo + '</div><h3>' + escapeHtml(channel.channel_number ? String(channel.channel_number).padStart(2,'0') + ' · ' + channel.name : channel.name) + '</h3><p>' + escapeHtml(channel.description || channel.category) + '</p><div class="channel-meta"><span>' + escapeHtml(channel.category.toUpperCase()) + '</span><span>' + escapeHtml(channel.parental_rating) + ' RATING</span></div><div class="channel-actions"><button class="btn btn-primary" data-channel-play="' + channel.id + '">▶ Watch</button><button class="btn btn-outline" data-channel-guide="' + channel.id + '" data-channel-name="' + escapeHtml(channel.name) + '">TV Guide</button></div></article>';
  }).join('');
  const guideHtml = guideChannels.filter(channel => {
    const categories = (channel.categories || []).map(value => String(value).toLowerCase());
    if (kidsMode && !categories.includes('kids')) return false;
    return activeChannelCategory === 'all' || categories.includes(activeChannelCategory);
  }).map(channel => {
    const category = (channel.categories || ['general']).join(' · ');
    const logo = channel.logo ? '<img src="' + escapeHtml(channel.logo) + '" alt="' + escapeHtml(channel.name) + '" loading="lazy">' : escapeHtml(String(channel.name || 'TV').slice(0,2).toUpperCase());
    return '<article class="channel-card"><div class="channel-live-tag">ZIMBABWE TV GUIDE</div><div class="channel-logo">' + logo + '</div><h3>' + escapeHtml(channel.name) + '</h3><p>' + escapeHtml([channel.owner, category].filter(Boolean).join(' · ')) + '</p><div class="channel-meta"><span>SCHEDULE DATA</span><span>NOT A VIDEO STREAM</span></div><div class="channel-actions"><button class="btn btn-outline" data-channel-guide="' + escapeHtml(channel.id) + '" data-channel-name="' + escapeHtml(channel.name) + '">View TV Guide</button></div></article>';
  }).join('');
  const errors = [];
  if (localResult.status === 'rejected') errors.push('ICEBACK channel list could not load.');
  if (guideResult.status === 'rejected') errors.push(guideResult.reason?.message || 'Zimbabwe TV Guide could not load.');
  channelGrid.innerHTML = (localHtml + guideHtml) || '<p class="muted">No channels were returned. Add licensed streams in Content Centre; TV Guide listings are shown separately and do not include video playback.</p>';
  if (errors.length) channelGrid.insertAdjacentHTML('beforeend','<p class="muted">' + escapeHtml(errors.join(' ')) + '</p>');
}
async function showChannelGuide(id, name) {
  const list = document.querySelector('#guide-list');
  document.querySelector('#guide-heading').textContent = 'TV Guide — ' + name;
  list.innerHTML = '<p class="muted">Loading schedule…</p>';
  try {
    const external = String(id).startsWith('ch_');
    const data = await memberApi(external
      ? '/api/tv-guide/channels/' + encodeURIComponent(id) + '/schedule'
      : '/api/channels/' + encodeURIComponent(id) + '/guide');
    const programmes = data.programmes || [];
    const programmeHtml = programmes.map(item => {
      const start = item.starts_at || item.start, stop = item.ends_at || item.stop;
      const description = item.synopsis || item.descr || item.description || item.sub_title || '';
      return '<div class="guide-item"><span><strong>' + escapeHtml(item.title) + '</strong><br><span class="muted">' + escapeHtml(description) + '</span></span><small>' + (start ? new Date(start).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) : '') + ' – ' + (stop ? new Date(stop).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) : '') + '</small></div>';
    }).join('');
    const notice = external ? '<p class="muted">TV Guide data only — this listing does not provide a playable stream. The free API key shows yesterday’s schedule; current and upcoming listings require the Live plan.</p>' : '';
    list.innerHTML = (programmeHtml || '<p class="muted">No programme listings were returned for this date.</p>') + notice;
  } catch (error) { list.innerHTML = '<p class="member-error">' + escapeHtml(error.message) + '</p>'; }
}
async function playChannel(id) {
  try {
    const data = await memberApi('/api/channels/' + encodeURIComponent(id) + '/play');
    document.querySelector('#player-title').textContent = data.title;
    document.querySelector('#player-message').textContent = 'Connecting to live channel…';
    playerDialog.showModal();
    if (hlsInstance) { hlsInstance.destroy(); hlsInstance = null; }
    video.pause(); video.removeAttribute('src'); video.load();
    const url = data.playbackUrl;
    if (video.canPlayType('application/vnd.apple.mpegurl')) video.src = url;
    else if (window.Hls && Hls.isSupported() && /\\.m3u8(?:$|\\?)/i.test(url)) {
      hlsInstance = new Hls({ capLevelToPlayerSize: true, maxBufferLength: qualityMode==='saver' ? 12 : 30, startLevel: -1 }); hlsInstance.on(Hls.Events.MANIFEST_PARSED, applyQualityMode); hlsInstance.loadSource(url); hlsInstance.attachMedia(video);
      hlsInstance.on(Hls.Events.ERROR, (_event, info) => { if (info.fatal) document.querySelector('#player-message').textContent = 'Channel unavailable. Check the provider stream and CORS permissions.'; });
    } else video.src = url;
    video.play().then(() => { document.querySelector('#player-message').textContent = ''; }).catch(() => { document.querySelector('#player-message').textContent = 'Press play to start the channel.'; });
  } catch (error) { alert(error.message); }
}
document.querySelector('#channel-filters').addEventListener('click', event => {
  const button = event.target.closest('[data-channel-category]');
  if (!button) return;
  document.querySelectorAll('[data-channel-category]').forEach(item => item.classList.toggle('active', item === button));
  activeChannelCategory = button.dataset.channelCategory;
  loadChannels();
});
document.querySelector('#kids-mode').addEventListener('change', event => {
  kidsMode = event.target.checked;
  if (kidsMode) {
    activeChannelCategory = 'kids';
    document.querySelectorAll('[data-channel-category]').forEach(item => item.classList.toggle('active', item.dataset.channelCategory === 'kids'));
  }
  loadChannels();
});
document.querySelector('#channel-grid').addEventListener('click', event => {
  const play = event.target.closest('[data-channel-play]');
  const guide = event.target.closest('[data-channel-guide]');
  if (play) playChannel(play.dataset.channelPlay);
  if (guide) showChannelGuide(guide.dataset.channelGuide, guide.dataset.channelName);
});
if (!token) {
  window.location.replace('/');
} else {
  memberApi('/api/keys/status')
    .then(data => {
      detail.textContent = data.expiresAt
        ? 'Your pass is active until ' + new Date(data.expiresAt).toLocaleString() + '. This device is registered.'
        : 'Your pass has no expiry date. This device is registered.';
      loadCatalogue();
      loadChannels();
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
