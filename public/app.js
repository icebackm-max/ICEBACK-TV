const $ = (s) => document.querySelector(s);
const dialog = $('#key-dialog');
let welcomeSpoken = false;
let welcomeAttempted = false;
function chooseWelcomeVoice() {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const preferred = voices.find(voice => /female|zira|samantha|victoria|karen|susan|ava|jenny|aria|natasha|sara|google uk english female|microsoft.*(zira|aria|jenny)/i.test(voice.name));
  return preferred || voices.find(voice => /^en(-|_)/i.test(voice.lang)) || voices[0] || null;
}
function speakIcebackWelcome() {
  const note = $('#welcome-audio-note');
  if (!('speechSynthesis' in window)) {
    if (note) note.textContent = 'Voice playback is not supported in this browser.';
    return;
  }
  window.speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance('Welcome to ICEBACK TV! We are so happy you are here. Your world of entertainment starts right now. Discover amazing movies, exciting series, live television and unforgettable moments. Make yourself comfortable, and enjoy your ICEBACK TV experience. Welcome home!');
  const voice = chooseWelcomeVoice();
  if (voice) { speech.voice = voice; speech.lang = voice.lang || 'en-US'; }
  else speech.lang = 'en-US';
  speech.rate = 0.91;
  speech.pitch = 1.16;
  speech.volume = 1;
  speech.onstart = () => {
    welcomeSpoken = true;
    if (note) note.textContent = '♫ Your ICEBACK welcome is playing';
  };
  speech.onend = () => {
    if (note) note.textContent = 'Welcome to ICEBACK TV — enjoy your visit';
  };
  speech.onerror = () => {
    if (note) note.textContent = 'Tap “Replay welcome voice” to hear your greeting';
  };
  try { window.speechSynthesis.speak(speech); }
  catch (_) { if (note) note.textContent = 'Tap “Replay welcome voice” to enable sound'; }
}
$('#welcome-voice')?.addEventListener('click', speakIcebackWelcome);
if ('speechSynthesis' in window) {
  window.addEventListener('load', () => {
    window.setTimeout(() => {
      if (welcomeSpoken || welcomeAttempted) return;
      welcomeAttempted = true;
      speakIcebackWelcome();
    }, 900);
  }, { once: true });
  const enableOnFirstGesture = () => {
    if (!welcomeSpoken && !welcomeAttempted) {
      welcomeAttempted = true;
      speakIcebackWelcome();
    }
    window.removeEventListener('pointerdown', enableOnFirstGesture, true);
    window.removeEventListener('keydown', enableOnFirstGesture, true);
  };
  window.addEventListener('pointerdown', enableOnFirstGesture, true);
  window.addEventListener('keydown', enableOnFirstGesture, true);
}
const openDialog = () => dialog.showModal();
$('#open-key').addEventListener('click', openDialog);
$('#hero-key').addEventListener('click', openDialog);
$('#close-key').addEventListener('click', () => dialog.close());
$('#year').textContent = new Date().getFullYear();

const deviceId = () => {
  let id = localStorage.getItem('iceback-device-id');
  if (!id) {
    id = (crypto.randomUUID ? crypto.randomUUID() : 'device-' + Math.random().toString(36).slice(2));
    localStorage.setItem('iceback-device-id', id);
  }
  return id;
};
$('#activate-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = $('#activate-message');
  const button = event.currentTarget.querySelector('button');
  message.textContent = 'Checking your access…';
  message.className = '';
  button.disabled = true;
  try {
    const response = await fetch('/api/keys/activate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: $('#access-code').value,
        deviceId: deviceId(),
        deviceName: navigator.userAgent.slice(0, 75)
      })
    });
    const data = await response.json();
    if (!response.ok) {
      const adminCheck = await fetch('/api/admin/verify', { headers: { Authorization: 'Bearer ' + $('#access-code').value.trim() } });
      if (adminCheck.ok) {
        sessionStorage.setItem('iceback-admin-key', $('#access-code').value.trim());
        message.textContent = 'Administrator verified. Opening control room…';
        message.className = 'success';
        window.location.assign('/admin.html');
        return;
      }
      throw new Error(data.error || 'Activation failed.');
    }
    localStorage.setItem('iceback-session', data.token);
    message.textContent = 'Access activated. Opening your ICEBACK TV membership…';
    message.className = 'success';
    window.location.assign('/watch.html?welcome=1');
  } catch (error) {
    message.textContent = error.message + ' Need help? Contact support below.';
  } finally { button.disabled = false; }
});

let installPrompt;
const installButton = $('#install-app');
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  installButton.disabled = false;
});
installButton.addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  installButton.disabled = true;
});
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

fetch('/api/config').then(r => r.json()).then(config => {
  if (config.apkUrl) {
    const link = $('#apk-link');
    link.href = config.apkUrl;
    link.textContent = 'Download official Android APK ↗';
    link.target = '_blank';
    link.rel = 'noopener';
    link.closest('.device-card').querySelector('.status-pill').textContent = 'AVAILABLE';
    link.closest('.device-card').querySelector('.status-pill').classList.add('status-ready');
  }
}).catch(() => {});

const waitlistForm = $('#waitlist-form');
if (waitlistForm) {
  const interestSelect = $('#waitlist-interest');
  const tvDetails = $('#tv-details');
  const tvBrand = $('#tv-brand');
  const syncTvFields = () => {
    const visible = interestSelect.value === 'smart_tv';
    tvDetails.hidden = !visible;
    tvBrand.required = visible;
  };
  interestSelect.addEventListener('change', syncTvFields);
  syncTvFields();
  waitlistForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = waitlistForm.querySelector('button[type="submit"]');
    const message = $('#waitlist-message');
    const payload = Object.fromEntries(new FormData(waitlistForm).entries());
    button.disabled = true;
    message.textContent = 'Adding you to the notification list…';
    message.className = '';
    try {
      const response = await fetch('/api/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not submit your request.');
      message.textContent = 'Thank you! You’re on the ICEBACK TV notification list.';
      message.className = 'success';
      waitlistForm.reset();
      syncTvFields();
    } catch (error) { message.textContent = error.message; }
    finally { button.disabled = false; }
  });
}
