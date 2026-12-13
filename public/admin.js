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
    const [stats, keys, waitlist, catalogue, channels, programmes, creatorSubmissions, paymentSummary, paymentOrders, paymentSettings, visitorStats] = await Promise.all([api('/api/admin/overview'), api('/api/admin/keys'), api('/api/admin/waitlist'), api('/api/admin/catalogue'), api('/api/admin/channels'), api('/api/admin/programmes'), api('/api/admin/creator-submissions'), api('/api/admin/payments/summary'), api('/api/admin/payments/orders'), api('/api/admin/payments/settings'), api('/api/admin/visitor-stats')]);
    $('#visitor-total').textContent = Number(visitorStats.total_visitors).toLocaleString();
    $('#visitor-today').textContent = Number(visitorStats.visitors_today).toLocaleString();
    $('#visitor-pageviews').textContent = Number(visitorStats.total_page_views).toLocaleString();
    $('#visitor-recent').textContent = Number(visitorStats.recent_browser_pages).toLocaleString();
    $('#downloads-today').textContent = Number(visitorStats.downloads_today || 0).toLocaleString();
    $('#downloads-total').textContent = Number(visitorStats.total_downloads || 0).toLocaleString();
    $('#installs-today').textContent = Number(visitorStats.installs_today || 0).toLocaleString();
    $('#unique-today').textContent = Number(visitorStats.visitors_today || 0).toLocaleString();
    $('#analytics-history').innerHTML = (visitorStats.daily || []).slice().reverse().map(day => '<tr><td>' + new Date(day.day).toLocaleDateString() + '</td><td>' + Number(day.visitors).toLocaleString() + '</td><td>' + Number(day.views).toLocaleString() + '</td><td>' + Number(day.downloads).toLocaleString() + '</td><td>' + Number(day.installs).toLocaleString() + '</td></tr>').join('') || '<tr><td colspan="5">No analytics recorded yet.</td></tr>';
    fetch('/api/sports/provider-status').then(r => r.json()).then(s => { const el=$('#football-key-status'); el.textContent=s.configured ? 'Football data API: configured ✓ (API key stays private on the server).' : 'Football data API: not configured. Add FOOTBALL_API_KEY in Render → Environment to enable real fixtures, live scores and team search.'; el.className='admin-message'; }).catch(() => { $('#football-key-status').textContent='Could not check football data API status.'; });
    $('#total-keys').textContent = stats.total_keys;
    $('#active-keys').textContent = stats.active_keys;
    $('#inactive-keys').textContent = stats.inactive_keys;
    $('#registered-devices').textContent = stats.registered_devices;
    $('#content-body').innerHTML = catalogue.items.map(item => '<tr><td>' + escapeHtml(item.title) + '</td><td>' + escapeHtml(item.content_type) + '</td><td>' + escapeHtml(item.category || '—') + '</td><td>' + (item.playback_url ? 'Configured' : 'Missing') + '</td><td>' + (item.is_published ? 'Yes' : 'No') + '</td><td><button class="danger" data-toggle-content="' + item.id + '" data-published="' + (!item.is_published) + '">' + (item.is_published ? 'Unpublish' : 'Publish') + '</button> <button class="danger" data-delete-content="' + item.id + '">Delete</button></td></tr>').join('') || '<tr><td colspan="6">No catalogue items yet.</td></tr>';
    $('#channels-body').innerHTML = channels.channels.map(c => '<tr><td>' + (c.channel_number || '—') + '</td><td>' + escapeHtml(c.name) + '</td><td>' + escapeHtml(c.category) + '</td><td>' + escapeHtml(c.parental_rating) + '</td><td>' + (c.playback_url ? 'Configured' : 'Missing') + '</td><td>' + (c.is_published ? 'Yes' : 'No') + '</td><td><button class="danger" data-toggle-channel="' + c.id + '" data-published="' + (!c.is_published) + '">' + (c.is_published ? 'Unpublish' : 'Publish') + '</button> <button class="danger" data-delete-channel="' + c.id + '">Delete</button></td></tr>').join('') || '<tr><td colspan="7">No channels added yet.</td></tr>';
    $('#programme-channel').innerHTML = '<option value="">Choose channel</option>' + channels.channels.map(c => '<option value="' + c.id + '">' + escapeHtml(c.name) + '</option>').join('');
    $('#programmes-body').innerHTML = programmes.programmes.map(p => '<tr><td>' + escapeHtml(p.channel_name) + '</td><td>' + escapeHtml(p.title) + '</td><td>' + new Date(p.starts_at).toLocaleString() + '</td><td>' + new Date(p.ends_at).toLocaleString() + '</td><td>' + escapeHtml(p.parental_rating) + '</td></tr>').join('') || '<tr><td colspan="5">No schedule items added yet.</td></tr>';
    $('#waitlist-body').innerHTML = waitlist.customers.map(c => '<tr><td>' + escapeHtml(c.customer_name) + '</td><td>' + escapeHtml(c.phone) + '</td><td>' + (c.interest === 'android_apk' ? 'Android APK' : 'Smart TV') + '</td><td>' + escapeHtml([c.tv_brand, c.tv_model].filter(Boolean).join(' / ') || '—') + '</td><td>' + new Date(c.created_at).toLocaleDateString() + '</td><td>' + (c.notified_at ? 'Notified' : 'Waiting') + '</td><td>' + (c.notified_at ? '—' : '<button class="danger" data-notified="' + c.id + '">Mark notified</button>') + '</td></tr>').join('') || '<tr><td colspan="7">No notification requests yet.</td></tr>';
    $('#creator-submissions-body').innerHTML = creatorSubmissions.submissions.map(s => '<tr><td><strong>' + escapeHtml(s.title) + '</strong><br><small>' + escapeHtml(s.display_name) + ' (@' + escapeHtml(s.username) + ')</small><br><small>' + escapeHtml(s.category) + '</small></td><td>' + escapeHtml(s.content_type) + '</td><td>' + new Date(s.release_date).toLocaleDateString() + '</td><td>' + (s.rights_confirmed ? 'Yes' : 'No') + '</td><td><a href="' + escapeHtml(s.poster_url) + '" target="_blank" rel="noopener">Poster</a> · <a href="' + escapeHtml(s.playback_url) + '" target="_blank" rel="noopener">Preview</a>' + (s.trailer_url ? ' · <a href="' + escapeHtml(s.trailer_url) + '" target="_blank" rel="noopener">Trailer</a>' : '') + '</td><td>' + escapeHtml(s.status) + (s.review_note ? '<br><small>' + escapeHtml(s.review_note) + '</small>' : '') + '</td><td><button class="danger" data-review-submission="' + s.id + '" data-review-status="approved">Approve</button> <button class="danger" data-review-submission="' + s.id + '" data-review-status="rejected">Reject</button></td></tr>').join('') || '<tr><td colspan="7">No creator submissions yet.</td></tr>';
$('#keys-body').innerHTML = keys.keys.map(k => {
      const graceDays = Number(paymentSettings.settings.grace_days ?? 1);
      const pastExpiry = k.expires_at && new Date(k.expires_at).getTime() <= Date.now();
      const expired = k.expires_at && new Date(k.expires_at).getTime() + graceDays * 86400000 <= Date.now();
      const status = k.status === 'revoked' ? 'Revoked' : expired ? 'Expired' : pastExpiry ? 'Grace period' : 'Active';
      return '<tr><td>' + k.id + '</td><td>' + escapeHtml(k.label || '—') + '</td><td>' + status + '</td><td>' + (k.expires_at ? new Date(k.expires_at).toLocaleString() : 'Lifetime') + '</td><td>' + k.max_devices + '</td><td>' + (status !== 'Revoked' && status !== 'Expired' ? '<button class="danger" data-revoke="' + k.id + '">Revoke</button>' : '—') + '</td></tr>';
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
    $('#key-days').value = '30';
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
$('#channel-form').addEventListener('submit', async event => {
  event.preventDefault();
  const message = $('#channel-message');
  try {
    const result = await api('/api/admin/channels', { method: 'POST', body: JSON.stringify({
      name: $('#channel-name').value, channelNumber: $('#channel-number').value,
      category: $('#channel-category').value, parentalRating: $('#channel-rating').value,
      logoUrl: $('#channel-logo').value, playbackUrl: $('#channel-stream').value,
      sortOrder: Number($('#channel-order').value), description: $('#channel-description').value,
      isPublished: $('#channel-publish').checked
    }) });
    message.textContent = 'Added channel: ' + result.channel.name;
    message.className = 'admin-message success';
    event.currentTarget.reset();
    $('#channel-order').value = '100';
    await refresh();
  } catch (error) { message.textContent = error.message; }
});
$('#channels-body').addEventListener('click', async event => {
  const toggle = event.target.closest('[data-toggle-channel]');
  const remove = event.target.closest('[data-delete-channel]');
  try {
    if (toggle) await api('/api/admin/channels/' + toggle.dataset.toggleChannel, { method: 'PATCH', body: JSON.stringify({ isPublished: toggle.dataset.published === 'true' }) });
    if (remove && confirm('Delete this channel and its TV guide schedule?')) await api('/api/admin/channels/' + remove.dataset.deleteChannel, { method: 'DELETE' });
    await refresh();
  } catch (error) { alert(error.message); }
});
$('#programme-form').addEventListener('submit', async event => {
  event.preventDefault();
  const message = $('#programme-message');
  try {
    const result = await api('/api/admin/programmes', { method: 'POST', body: JSON.stringify({
      channelId: $('#programme-channel').value, title: $('#programme-title').value,
      synopsis: $('#programme-synopsis').value,
      startsAt: new Date($('#programme-start').value).toISOString(),
      endsAt: new Date($('#programme-end').value).toISOString(),
      parentalRating: $('#programme-rating').value
    }) });
    message.textContent = 'Schedule added: ' + result.programme.title;
    message.className = 'admin-message success';
    event.currentTarget.reset();
    await refresh();
  } catch (error) { message.textContent = error.message; }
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

$('#creator-submissions-body').addEventListener('click', async event => {
  const button = event.target.closest('[data-review-submission]');
  if (!button) return;
  const status = button.dataset.reviewStatus;
  const note = status === 'rejected' ? (prompt('Reason for rejection (shown to creator):') || '') : (prompt('Optional review note:') || '');
  if (status === 'rejected' && !note.trim()) return alert('Please provide a short reason before rejecting.');
  if (!confirm(status === 'approved' ? 'Approve this creator submission? Verify distribution rights first.' : 'Reject this creator submission?')) return;
  try {
    await api('/api/admin/creator-submissions/' + button.dataset.reviewSubmission, { method: 'PATCH', body: JSON.stringify({ status, reviewNote: note }) });
    await refresh();
  } catch (error) { alert(error.message); }
});

$('#payment-settings-form').addEventListener('submit', async event => {
  event.preventDefault();
  const message=$('#payment-settings-message');
  try {
    await api('/api/admin/payments/settings',{method:'PUT',body:JSON.stringify({
      ecocashNumber:$('#ecocash-number').value,ecocashAccountName:$('#ecocash-name').value,
      onemoneyNumber:$('#onemoney-number').value,onemoneyAccountName:$('#onemoney-name').value,
      currency:$('#payment-currency').value,graceDays:Number($('#payment-grace').value)
    })});
    message.textContent='Payment receiving details saved.';message.className='admin-message success';await refresh();
  } catch(e){message.textContent=e.message;}
});
$('#payment-package-form').addEventListener('submit', async event => {
  event.preventDefault();const message=$('#package-message');
  try {
    const id=$('#package-id').value;
    await api('/api/admin/payments/packages',{method:'POST',body:JSON.stringify({
      id:id?Number(id):null,name:$('#package-name').value,description:$('#package-description').value,
      price:Number($('#package-price').value),currency:$('#package-currency').value,
      durationDays:Number($('#package-days').value),maxDevices:Number($('#package-devices').value),
      isActive:$('#package-active').checked
    })});
    message.textContent='Subscription package saved.';message.className='admin-message success';
    $('#package-id').value='';await refresh();
  } catch(e){message.textContent=e.message;}
});
$('#payment-packages-body').addEventListener('click',event=>{
  const button=event.target.closest('[data-edit-package]');if(!button)return;
  api('/api/admin/payments/settings').then(d=>{
    const p=d.packages.find(x=>String(x.id)===button.dataset.editPackage);if(!p)return;
    $('#package-id').value=p.id;$('#package-name').value=p.name;$('#package-description').value=p.description||'';
    $('#package-price').value=p.price;$('#package-currency').value=p.currency;$('#package-days').value=p.duration_days;
    $('#package-devices').value=p.max_devices;$('#package-active').checked=p.is_active;
    $('#package-name').focus();
  }).catch(e=>alert(e.message));
});
$('#payment-orders-body').addEventListener('click',async event=>{
  const approve=event.target.closest('[data-approve-payment]');const reject=event.target.closest('[data-reject-payment]');
  if(!approve&&!reject)return;
  try {
    if(approve){
      if(!confirm('Have you verified this transaction in the actual EcoCash or OneMoney merchant account?'))return;
      const note=prompt('Optional administrator note:')||'';
      const result=await api('/api/admin/payments/orders/'+approve.dataset.approvePayment+'/approve',{method:'POST',body:JSON.stringify({adminNote:note})});
      $('#payment-review-message').textContent=result.accessKey?'APPROVED — NEW ACCESS KEY (copy now): '+result.accessKey+' · Expires: '+new Date(result.expiresAt).toLocaleString():result.message+' Expires: '+new Date(result.expiresAt).toLocaleString();
      $('#payment-review-message').className='admin-message success';
    } else {
      const note=prompt('Reason for rejecting this payment:');if(!note||!note.trim())return;
      await api('/api/admin/payments/orders/'+reject.dataset.rejectPayment+'/reject',{method:'POST',body:JSON.stringify({adminNote:note})});
      $('#payment-review-message').textContent='Payment order rejected.';$('#payment-review-message').className='admin-message';
    }
    await refresh();
    if(approve){ $('#payment-review-message').textContent=result.accessKey?'APPROVED — NEW ACCESS KEY (copy now): '+result.accessKey+' · Expires: '+new Date(result.expiresAt).toLocaleString():result.message+' Expires: '+new Date(result.expiresAt).toLocaleString(); $('#payment-review-message').className='admin-message success'; }
  } catch(e){alert(e.message);}
});
