const $ = (s) => document.querySelector(s);
const dialog = $('#key-dialog');
function speakIcebackWelcome() {
  if (!('speechSynthesis' in window)) { alert('Voice welcome is not supported by this browser.'); return; }
  window.speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance('Welcome to ICEBACK TV. Your world of entertainment starts here. Discover movies, series, live channels and stories from Zimbabwe and around the world. Thank you for choosing ICEBACK TV. Sit back, relax and enjoy the show.');
  speech.lang = 'en-US'; speech.rate = 0.94; speech.pitch = 1.02;
  window.speechSynthesis.speak(speech);
}
$('#welcome-voice')?.addEventListener('click', speakIcebackWelcome);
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
