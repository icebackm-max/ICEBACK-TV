(() => {
  const $ = (selector) => document.querySelector(selector);
  let adminKey = sessionStorage.getItem('iceback-admin-key') || '';
  const headers = () => ({'Content-Type':'application/json',Authorization:'Bearer '+adminKey});
  async function api(url, options={}) {
    const response = await fetch(url,{...options,headers:{...headers(),...(options.headers||{})}});
    const data = await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  }
  function requireKey() {
    if(!adminKey) {
      adminKey = window.prompt('Enter your ICEBACK administrator API key. It is stored only in this browser tab session:') || '';
      if(adminKey) sessionStorage.setItem('iceback-admin-key',adminKey);
    }
    return Boolean(adminKey);
  }
  async function refresh() {
    if(!requireKey()) { $('#auth-status').textContent='Administrator key is required. Sign in on the Admin dashboard first.'; return; }
    try {
      const data=await api('/api/admin/channels');
      $('#auth-status').textContent='Administrator connected · '+data.channels.length+' channel(s) found.';
      $('#channel-rows').innerHTML=data.channels.map(channel=>{
        const logo=channel.logo_url ? '<img class="logo" loading="lazy" alt="" src="'+escapeHtml(channel.logo_url)+'" onerror="this.style.display=\'none\'">' : '<span class="logo" style="display:grid;place-items:center;color:#17182b">TV</span>';
        const stream=channel.playback_url ? '<a href="'+escapeHtml(channel.playback_url)+'" target="_blank" rel="noopener">Open feed ↗</a>' : 'Not added';
        return '<tr><td>'+logo+'</td><td>'+escapeHtml(channel.channel_number || '—')+' · '+escapeHtml(channel.name)+'</td><td>'+escapeHtml(channel.category)+'</td><td>'+stream+'</td><td>'+(channel.is_published?'Published':'Draft')+'</td><td><button class="btn btn-outline" data-toggle="'+channel.id+'" data-published="'+(!channel.is_published)+'">'+(channel.is_published?'Unpublish':'Publish')+'</button></td></tr>';
      }).join('') || '<tr><td colspan="6">No channels yet. Add your first channel above.</td></tr>';
    } catch(error) {
      $('#auth-status').textContent=error.message;
      if(/authorization|required|401/i.test(error.message)) { sessionStorage.removeItem('iceback-admin-key'); adminKey=''; }
    }
  }
  function validateChannel(item) {
    const name=String(item.name||'').trim();
    const category=String(item.category||'general').toLowerCase();
    const categories=['kids','family','indian','action','movies','news','sports','music','documentary','lifestyle','religion','general','zimbabwe'];
    const rating=String(item.parentalRating||'G').toUpperCase();
    const validHttps=value=>{if(!value)return true;try{return new URL(value).protocol==='https:';}catch{return false;}};
    if(!name) throw new Error('Every imported channel needs a name.');
    if(!categories.includes(category)) throw new Error('Invalid category for '+name+'.');
    if(!['G','PG','12','15','18'].includes(rating)) throw new Error('Invalid parental rating for '+name+'.');
    if(!validHttps(item.logoUrl)||!validHttps(item.playbackUrl)) throw new Error('Logo and stream links must use HTTPS for '+name+'.');
    if(item.isPublished===true&&!item.playbackUrl) throw new Error('Published channel '+name+' needs a stream URL.');
    return {name,channelNumber:item.channelNumber ?? null,category,parentalRating:rating,logoUrl:item.logoUrl||'',playbackUrl:item.playbackUrl||'',description:item.description||'',sortOrder:Number.isInteger(Number(item.sortOrder))?Number(item.sortOrder):100,isPublished:item.isPublished===true};
  }
  $('#channel-form').addEventListener('submit',async event=>{
    event.preventDefault(); if(!requireKey()) return;
    const status=$('#form-status'); status.textContent='Saving channel…';
    try {
      const result=await api('/api/admin/channels',{method:'POST',body:JSON.stringify({name:$('#name').value,channelNumber:$('#number').value,category:$('#category').value,parentalRating:$('#rating').value,logoUrl:$('#logo').value,playbackUrl:$('#stream').value,description:$('#description').value,isPublished:$('#publish').checked})});
      status.textContent='Saved '+result.channel.name+'.';
      event.target.reset(); await refresh();
    } catch(error){status.textContent=error.message;}
  });
  $('#test-stream').addEventListener('click',async()=>{
    const url=$('#stream').value.trim(),status=$('#form-status');
    if(!url){status.textContent='Paste an authorized HTTPS .m3u8 URL first.';return;}
    let parsed;try{parsed=new URL(url);}catch{status.textContent='That is not a valid URL.';return;}
    if(parsed.protocol!=='https:'){status.textContent='Only HTTPS stream URLs are accepted.';return;}
    if(!/\.m3u8(?:$|[?#])/i.test(parsed.href)){status.textContent='This URL does not look like an HLS .m3u8 playlist. It may be another supported format, but it is not an HLS playlist URL.';return;}
    status.textContent='Checking playlist access…';
    try {
      const response=await fetch(url,{mode:'cors',headers:{Accept:'application/vnd.apple.mpegurl,application/x-mpegURL,*/*'}});
      if(!response.ok){status.textContent='Provider responded with HTTP '+response.status+'. Check the URL, access restrictions and provider permission.';return;}
      const body=(await response.text()).slice(0,4096);
      status.textContent=body.includes('#EXTM3U')?'Playlist reachable and contains #EXTM3U. This confirms the playlist response only; test actual playback on Android, web and TV before publishing.':'URL responded, but #EXTM3U was not found. Check that this is the direct playlist URL.';
    } catch(error) {
      status.textContent='Browser could not read this playlist (often a CORS restriction). The link may still work in a player. Test it with your provider/player before publishing.';
    }
  });
  $('#json-file').addEventListener('change',async event=>{
    const file=event.target.files?.[0]; if(!file)return;
    $('#bulk-json').value=await file.text();
  });
  $('#import-json').addEventListener('click',async()=>{
    if(!requireKey())return;
    const status=$('#import-status');let items;
    try {items=JSON.parse($('#bulk-json').value);if(!Array.isArray(items)||!items.length||items.length>100)throw new Error('Provide a JSON array containing 1–100 channels.');items=items.map(validateChannel);}
    catch(error){status.textContent=error.message;return;}
    status.textContent='Importing '+items.length+' channel(s)…';let added=0,failed=[];
    for(const item of items){try{await api('/api/admin/channels',{method:'POST',body:JSON.stringify(item)});added++;}catch(error){failed.push(item.name+': '+error.message);}}
    status.textContent='Imported '+added+' of '+items.length+'. '+(failed.length?'Errors: '+failed.join(' | '):'All channels saved.');
    await refresh();
  });
  $('#channel-rows').addEventListener('click',async event=>{
    const button=event.target.closest('[data-toggle]');if(!button)return;
    try{await api('/api/admin/channels/'+button.dataset.toggle,{method:'PATCH',body:JSON.stringify({isPublished:button.dataset.published==='true'})});await refresh();}
    catch(error){$('#library-status').textContent=error.message;}
  });
  $('#refresh').addEventListener('click',refresh);
  $('#download-template').addEventListener('click',()=>{
    const template=[{name:'Example licensed channel',channelNumber:101,category:'news',parentalRating:'G',logoUrl:'https://your-domain.example/logos/channel.png',playbackUrl:'https://provider.example/live/channel.m3u8',description:'Add a description and only use a stream you are authorized to distribute.',sortOrder:100,isPublished:false}];
    const blob=new Blob([JSON.stringify(template,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='iceback-channel-import-template.json';a.click();URL.revokeObjectURL(url);
  });
  refresh();
})();