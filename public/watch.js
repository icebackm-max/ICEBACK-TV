const token = localStorage.getItem('iceback-session');
const detail = document.querySelector('#member-detail');
const errorBox = document.querySelector('#member-error');
if (!token) {
  window.location.replace('/');
} else {
  fetch('/api/keys/status', { headers: { Authorization: 'Bearer ' + token } })
    .then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Your membership could not be verified.');
      detail.textContent = data.expiresAt
        ? 'Your pass is active until ' + new Date(data.expiresAt).toLocaleString() + '. This device is registered.'
        : 'Your pass has no expiry date. This device is registered.';
    })
    .catch(error => {
      localStorage.removeItem('iceback-session');
      errorBox.textContent = error.message + ' Please return home and activate a valid key.';
      setTimeout(() => window.location.replace('/'), 2500);
    });
}
document.querySelector('#member-logout').addEventListener('click', () => {
  localStorage.removeItem('iceback-session');
  window.location.replace('/');
});
