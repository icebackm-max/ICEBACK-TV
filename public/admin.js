const $ = (s) => document.querySelector(s);
let secret = sessionStorage.getItem('iceback-admin-key') || '';
const authHeaders = () => ({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret });
async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...authHeaders(), ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
function showDashboard() {
  $('#login-view').hidden = true;
  $('#dashboard').hidden = false;
  refresh();
}
async function refresh() {
  try {
    const [stats, keys, waitlist, catalogue] = await Promise.all([api('/api/admin/overview'), api('/api/admin/keys'), api('/api/admin/waitlist'), api('/api/admin/catalogue')]);
    $('#total-keys').textContent = stats.total_keys;
    $('#active-keys').textContent = stats.active_keys;
    $('#inactive-keys').textContent = stats.inactive_keys;
    $('#registered-devices').textContent = stats.registered_devices;
    $('#content-body').innerHTML = catalogue.items.map(item => '<tr><td>' + escapeHtml(item.title) + '</td><td>' + escapeHtml(item.content_type) + '</td><td>' + escapeHtml(item.category || '—') + '</td><td>' + (item.playback_url ? 'Configured' : 'Missing') + '</td><td>' + (item.is_published ? 'Yes' : 'No') + '</td><td><button class="danger" data-toggle-content="' + item.id + '" data-published="' + (!item.is_published) + '">' + (item.is_published ? 'Unpublish' : 'Publish') + '</button> <button class="danger" data-delete-content="' + item.id + '">Delete</button></td></tr>').join('') || '<tr><td colspan="6">No catalogue items yet.</td></tr>';
    $('#waitlist-body').innerHTML = waitlist.customers.map(c => '<tr><td>' + escapeHtml(c.customer_name) + '</td><td>' + escapeHtml(c.phone) + '</td><td>' + (c.interest === 'android_apk' ? 'Android APK' : 'Smart TV') + '</td><td>' + escapeHtml([c.tv_brand, c.tv_model].filter(Boolean).join(' / ') || '—') + '</td><td>' + new Date(c.created_at).toLocaleDateString() + '</td><td>' + (c.notified_at ? 'Notified' : 'Waiting') + '</td><td>' + (c.notified_at ? '—' : '<button class="danger" data-notified="' + c.id + '">Mark notified</button>') + '</td></tr>').join('') || '<tr><td colspan="7">No notification requests yet.</td></tr>';
    $('#keys-body').innerHTML = keys.keys.map(k => {
      const expired = k.expires_at && new Date(k.expires_at) <= new Date();
      const status = k.status === 'revoked' ? 'Revoked' : expired ? 'Expired' : 'Active';
      return '<tr><td>' + k.id + '</td><td>' + escapeHtml(k.label || '—') + '</td><td>' + status + '</td><td>' + (k.expires_at ? new Date(k.expires_at).toLocaleString() : 'Lifetime') + '</td><td>' + k.max_devices + '</td><td>' + (status === 'Active' ? '<button class="danger" data-revoke="' + k.id + '">Revoke</button>' : '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="6">No keys created yet.</td></tr>';
  } catch (error) {
    $('#login-message').textContent = error.message;
    $('#dashboard').hidden = true;
    $('#login-view').hidden = false;
    sessionStorage.removeItem('iceback-admin-key');
  }
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
$('#admin-login').addEventListener('click', async () => {
  secret = $('#admin-secret').value.trim();
  sessionStorage.setItem('iceback-admin-key', secret);
  try { await api('/api/admin/overview'); showDashboard(); }
  catch (e) { $('#login-message').textContent = e.message; sessionStorage.removeItem('iceback-admin-key'); }
});
$('#logout').addEventListener('click', () => { secret = ''; sessionStorage.removeItem('iceback-admin-key'); $('#dashboard').hidden = true; $('#login-view').hidden = false; });
$('#create-key').addEventListener('submit', async event => {
  event.preventDefault();
  const output = $('#created-key');
  try {
    const daysValue = $('#key-days').value.trim();
    const expiryValue = $('#key-expiry').value.trim();
    if (daysValue && expiryValue) throw new Error('Choose validity days OR a date and time, not both.');
    let expiresAt = null;
    if (expiryValue) {
      const parsed = new Date(expiryValue);
      if (Number.isNaN(parsed.getTime())) throw new Error('Enter a readable date and time, e.g. 3 November 2026 8:00 PM.');
      if (parsed <= new Date()) throw new Error('Expiry date and time must be in the future.');
      expiresAt = parsed.toISOString();
    }
    const result = await api('/api/admin/keys', { method: 'POST', body: JSON.stringify({
      label: $('#key-label').value,
      expiresAt,
      expiresInDays: daysValue ? Number(daysValue) : null,
      maxDevices: Number($('#key-devices').value)
    }) });
    output.textContent = 'NEW KEY (copy now): ' + result.code + ' — it will not be shown again.';
    output.className = 'admin-message success';
    $('#key-label').value = '';
    $('#key-days').value = '';
    $('#key-expiry').value = '';
    await refresh();
  } catch (e) { output.textContent = e.message; }
});
$('#waitlist-body').addEventListener('click', async event => { const button = event.target.closest('[data-notified]'); if (!button) return; try { await api('/api/admin/waitlist/' + button.dataset.notified + '/notified', { method: 'POST' }); await refresh(); } catch (e) { alert(e.message); } });
$('#keys-body').addEventListener('click', async event => {
  const button = event.target.closest('[data-revoke]');
  if (!button || !confirm('Revoke this access key?')) return;
  try { await api('/api/admin/keys/' + button.dataset.revoke + '/revoke', { method: 'POST' }); await refresh(); }
  catch (e) { alert(e.message); }
});
$('#content-form').addEventListener('submit', async event => {
  event.preventDefault();
  const message = $('#content-message');
  try {
    const result = await api('/api/admin/catalogue', { method: 'POST', body: JSON.stringify({
      title: $('#content-title').value, description: $('#content-description').value,
      contentType: $('#content-type').value, category: $('#content-category').value,
      releaseYear: $('#content-year').value, durationSeconds: $('#content-duration').value,
      posterUrl: $('#content-poster').value, playbackUrl: $('#content-playback').value,
      isPublished: $('#content-publish').checked
    }) });
    message.textContent = 'Added "' + result.item.title + '" to the catalogue.';
    message.className = 'admin-message success';
    event.currentTarget.reset();
    await refresh();
  } catch (error) { message.textContent = error.message; }
});
$('#content-body').addEventListener('click', async event => {
  const toggle = event.target.closest('[data-toggle-content]');
  const remove = event.target.closest('[data-delete-content]');
  try {
    if (toggle) await api('/api/admin/catalogue/' + toggle.dataset.toggleContent, { method: 'PATCH', body: JSON.stringify({ isPublished: toggle.dataset.published === 'true' }) });
    if (remove && confirm('Permanently delete this catalogue item?')) await api('/api/admin/catalogue/' + remove.dataset.deleteContent, { method: 'DELETE' });
    await refresh();
  } catch (error) { alert(error.message); }
});
if (secret) { $('#admin-secret').value = secret; api('/api/admin/overview').then(showDashboard).catch(() => { secret = ''; sessionStorage.removeItem('iceback-admin-key'); }); }
$('#admin-secret').addEventListener('keydown', event => { if (event.key === 'Enter') $('#admin-login').click(); });
