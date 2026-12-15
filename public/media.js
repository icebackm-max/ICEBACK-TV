const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const state={items:[],discovery:[],downloads:JSON.parse(localStorage.getItem('iceback-downloads')||'[]'),saved:JSON.parse(localStorage.getItem('iceback-saved')||'[]'),active:null,files:[],dataSaver:localStorage.getItem('iceback-data-saver')!=='off'};
const profile=JSON.parse(localStorage.getItem('iceback-profile')||'{"name":"Guest","bio":"","language":"English"}');
const countrySelect=document.querySelector('#search-country');
if(countrySelect){
  const countryCodes='AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
  const names=new Intl.DisplayNames(['en'],{type:'region'});
  const options=countryCodes.map(code=>({code,name:names.of(code)||code})).sort((a,b)=>a.name.localeCompare(b.name));
  countrySelect.innerHTML='<option value="">Worldwide</option>'+options.map(item=>'<option value="'+item.code+'">'+item.name+'</option>').join('');
  countrySelect.value='ZW';
}

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const size=n=>{n=Number(n||0);if(!n)return'Unknown size';const u=['B','KB','MB','GB'];let i=0;while(n>=1024&&i<u.length-1){n/=1024;i++}return n.toFixed(i>1?2:0)+' '+u[i]};
const openLicense=v=>/publicdomain|zero\/1\.0|licenses\/by\/|licenses\/by-sa\//i.test(String(v||''));
function profilePaint(){const name=profile.name||'Guest';$('#top-name').textContent=name;$('#avatar-initials').textContent=name.trim().charAt(0).toUpperCase()||'G';$('#profile-name').value=profile.name||'';$('#profile-bio').value=profile.bio||'';$('#profile-language').value=profile.language||'English'}
function dataPaint(){ $('#data-saver').checked=state.dataSaver;$('#data-state-label').textContent=state.dataSaver?'ON · Low data mode':'OFF · Standard mode';}
function counts(){ $('#download-count').textContent=state.downloads.length; }
function empty(msg,detail){$('#results').innerHTML='<div class="empty-state"><span>✦</span><b>'+esc(msg)+'</b><p>'+esc(detail)+'</p></div>'}
function card(item){const img=item.image?'<img loading="lazy" src="'+esc(item.image)+'" alt="">':'<span>'+(item.type==='audio'?'♫':'▶')+'</span>';return '<article class="media-card"><div class="media-art">'+img+'</div><div class="media-card-body"><h3>'+esc(item.title)+'</h3><p>'+esc(item.creator||'Open media collection')+'</p><div class="media-meta"><span>'+esc(item.year||item.type)+'</span><span>'+esc(item.licenseLabel||'Check licence')+'</span></div><div class="media-card-actions"><button class="primary-btn" data-open="'+esc(item.identifier)+'">Open / ↓</button><button class="outline-btn" data-save="'+esc(item.identifier)+'">♡ Save</button></div></div></article>'}

function discoveryCard(item,index){
  const image=item.image?'<img loading="lazy" src="'+esc(item.image)+'" alt="">':'<span>'+(item.kind==='track'||item.kind==='album'?'♫':'▶')+'</span>';
  const date=item.releaseDate?'Released '+item.releaseDate:item.publishedAt?'Published '+new Date(item.publishedAt).toLocaleString():'';
  return '<article class="media-card discovery-card"><div class="media-art">'+image+'<span class="provider-tag '+(item.provider==='Spotify'?'spotify-tag':item.provider==='MusicBrainz'?'musicbrainz-tag':item.provider==='Apple iTunes'?'itunes-tag':'youtube-tag')+'">'+esc(item.provider)+'</span></div><div class="media-card-body"><h3>'+esc(item.title)+'</h3><p>'+esc(item.creator||item.kind)+'</p><div class="media-meta"><span>'+esc(item.kind)+'</span><span>'+esc(item.provider)+'</span></div>'+(date?'<p class="media-date">'+esc(date)+'</p>':'')+'<div class="media-card-actions"><button class="primary-btn" data-discovery-open="'+index+'">'+(item.provider==='YouTube'?'Watch now':item.embedUrl||item.previewUrl?'Play / Preview':'Details / Source')+'</button><a class="outline-btn" href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">'+(item.provider==='YouTube'?'Watch on YouTube ↗':'Open source ↗')+'</a></div></div></article>';
}
async function search(q,type){
  if(!q.trim())return;
  const selected=type==='audio'?'music':type==='movies'?'video':type;
  $('#result-eyebrow').textContent='SEARCHING MUSIC, VIDEO & OPEN MEDIA';
  $('#section-title').textContent='Results for “'+q+'”';
  $('#result-count').textContent='Searching YouTube, free music catalogues and open media…';
  $('#provider-status').hidden=true;
  empty('Searching everywhere…','Looking for videos, songs, artists, channels and playlists.');
  try{
    const region=$('#search-country')?.value||'';
    const response=await fetch('/api/discovery/search?q='+encodeURIComponent(q.trim())+'&type='+encodeURIComponent(selected)+'&regionCode='+encodeURIComponent(region),{headers:{Accept:'application/json'}});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||'Search is temporarily unavailable.');
    state.discovery=data.results||[];
    let movieProviderMessage='';
    if(selected!=='music'){
      try{
        const movieResponse=await fetch('/api/discovery/movies?q='+encodeURIComponent(q.trim()),{headers:{Accept:'application/json'}});
        const movieData=await movieResponse.json();
        if(movieResponse.ok) state.discovery.push(...(movieData.results||[]));
        else movieProviderMessage=movieData.error||'Movie catalogue is temporarily unavailable.';
        if(movieData.configured===false) movieProviderMessage=movieData.message||'Movie catalogue setup is required.';
      }catch(_){movieProviderMessage='Movie catalogue is temporarily unavailable.';}
    }
    const archiveTypes=selected==='all'?['movies','audio']:[selected==='music'?'audio':'movies'];
    let archiveItems=[];
    for(const archiveType of archiveTypes){
      try{
        const archiveQuery=encodeURIComponent('('+q.trim().replace(/[():]/g,' ')+') AND mediatype:'+archiveType);
        const ar=await fetch('https://archive.org/advancedsearch.php?q='+archiveQuery+'&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&fl[]=description&fl[]=licenseurl&fl[]=mediatype&rows=6&page=1&output=json&sort[]=downloads desc',{headers:{Accept:'application/json'}});
        if(ar.ok){const ad=await ar.json();archiveItems.push(...(ad.response?.docs||[]).map(x=>({identifier:x.identifier,title:x.title||x.identifier,creator:x.creator||'',year:x.year||'',description:typeof x.description==='string'?x.description:'',license:x.licenseurl||'',licenseLabel:openLicense(x.licenseurl)?'Open licence':'Licence check',type:x.mediatype==='audio'?'audio':'movies',image:'https://archive.org/services/img/'+encodeURIComponent(x.identifier)})));}
      }catch(_){}
    }
    state.items=archiveItems;
    const providerMessage=[
      data.providers?.youtube?.error?'YouTube: '+data.providers.youtube.error:'',
      data.providers?.spotify?.error?'Spotify: '+data.providers.spotify.error:'',
      data.providers?.musicbrainz?.error?'MusicBrainz: '+data.providers.musicbrainz.error:'',
      data.providers?.itunes?.error?'Apple iTunes: '+data.providers.itunes.error:'',
      movieProviderMessage,
      data.message||''
    ].filter(Boolean).join(' · ');
    if(providerMessage){
      const status=$('#provider-status');
      status.textContent=providerMessage;
      if(selected!=='music'&&data.providers?.youtube?.error){
        const fallback=document.createElement('a');
        fallback.href='https://www.youtube.com/results?search_query='+encodeURIComponent(q.trim());
        fallback.target='_blank';fallback.rel='noopener noreferrer';
        fallback.textContent=' Search YouTube directly ↗';
        status.appendChild(fallback);
      }
      status.hidden=false;
    }
    const providerHtml=state.discovery.map(discoveryCard).join('');
    const archiveHtml=archiveItems.length?'<div class="result-group-title">OPEN-LICENSED MEDIA</div>'+archiveItems.map(card).join(''):'';
    $('#results').innerHTML=(providerHtml?'<div class="result-group-title">VIDEO & MUSIC DISCOVERY</div>'+providerHtml:'')+archiveHtml;
    if(!providerHtml&&!archiveHtml){const fallback=['African movies','action movie trailers','Zimbabwe music videos','gospel songs','football highlights','popular comedy videos'];$('#results').innerHTML='<div class="empty-state"><span>✦</span><b>No exact match found.</b><p>Try one of these related searches instead:</p><div class="suggestion-list">'+fallback.map(x=>'<button type="button" class="outline-btn" data-suggestion="'+esc(x)+'">'+esc(x)+'</button>').join('')+'</div></div>';}
    $('#result-count').textContent=state.discovery.length+' movie/video/music results · '+archiveItems.length+' open media results';
    $('#result-eyebrow').textContent='UNIVERSAL DISCOVERY';
  }catch(error){
    empty('Search could not finish',error.message);
    $('#result-count').textContent='Search unavailable';
  }
}
async function openDiscovery(index){
  const item=state.discovery[Number(index)];
  if(!item)return;
  const downloadControls=$('.download-controls');
  if(item.provider==='YouTube'&&item.kind==='video'){
    $('#dialog-title').textContent=item.title;
    $('#dialog-type').textContent='YOUTUBE VIDEO · OFFICIAL PLAYER';
    $('#dialog-description').textContent=[item.creator,item.description].filter(Boolean).join(' · ');
    $('#license-note').textContent='This video plays in YouTube’s official embedded player. ICEBACK does not host or re-upload it. Downloads are not offered here; use the creator’s authorised download or YouTube’s own offline features where available.';
    $('#quality-select').innerHTML='';
    $('#file-size').textContent='Quality controls are in the YouTube player';
    $('#download-button').disabled=true;
    $('#download-button').textContent='Not available for YouTube videos';
    if(downloadControls)downloadControls.hidden=true;
    const videoId=String(item.id||'');
    const safeId=/^[A-Za-z0-9_-]{11}$/.test(videoId);
    $('#source-link').href=safeId?'https://www.youtube.com/watch?v='+encodeURIComponent(videoId):item.url;
    $('#source-link').textContent='Watch on YouTube ↗';
    $('#player-wrap').innerHTML=safeId
      ? '<div class="youtube-player-shell"><iframe class="discovery-embed youtube-embed" src="https://www.youtube-nocookie.com/embed/'+encodeURIComponent(videoId)+'?rel=0&playsinline=1" title="'+esc(item.title)+'" loading="eager" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><p class="youtube-player-help">If the creator has disabled embedding or the video is restricted in your region, <a href="https://www.youtube.com/watch?v='+encodeURIComponent(videoId)+'" target="_blank" rel="noopener noreferrer">watch it on YouTube ↗</a>.</p>'
      : '<div class="empty-state"><b>Open this video on YouTube</b><p>The video ID was not supplied by the search provider.</p><a href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">Watch on YouTube ↗</a></div>';
    $('#media-dialog').showModal();
    return;
  }
  if(downloadControls)downloadControls.hidden=false;
  if(item.provider==='YouTube'&&item.kind==='channel'){
    $('#dialog-title').textContent=item.title;$('#dialog-type').textContent='YOUTUBE CHANNEL';
    $('#dialog-description').textContent=item.description||'Latest videos from this creator.';
    $('#license-note').textContent='Videos play through the official YouTube player. Availability is controlled by YouTube.';
    $('#quality-select').innerHTML='<option>Original YouTube quality controls</option>';
    $('#file-size').textContent='Channel videos';$('#download-button').disabled=true;if(downloadControls)downloadControls.hidden=true;
    $('#download-button').textContent='Downloads depend on creator permissions';
    $('#source-link').href=item.url;$('#source-link').textContent='Open YouTube channel ↗';
    $('#player-wrap').innerHTML='<div class="empty-state"><b>Loading channel videos…</b><p>Getting recent public uploads.</p></div>';
    $('#media-dialog').showModal();
    try{
      const response=await fetch('/api/discovery/channel/'+encodeURIComponent(item.id),{headers:{Accept:'application/json'}});
      const data=await response.json();if(!response.ok)throw new Error(data.error||'Channel could not load.');
      $('#dialog-title').textContent=data.channel?.title||item.title;
      $('#dialog-description').textContent=data.channel?.description||item.description||'';
      $('#player-wrap').innerHTML=(data.results||[]).map((video,i)=>'<article class="media-card channel-video-card"><div class="media-art">'+(video.image?'<img loading="lazy" src="'+esc(video.image)+'" alt="">':'▶')+'</div><div class="media-card-body"><h3>'+esc(video.title)+'</h3><p>'+esc(video.publishedAt?new Date(video.publishedAt).toLocaleString():video.creator)+'</p><button class="primary-btn" data-channel-video="'+i+'">Play video</button></div></article>').join('')||'<div class="empty-state"><b>No public uploads found.</b></div>';
      state.channelVideos=data.results||[];
    }catch(error){$('#player-wrap').innerHTML='<div class="empty-state"><b>Could not load this channel</b><p>'+esc(error.message)+'</p></div>';}
    return;
  }
  $('#dialog-title').textContent=item.title;
  $('#dialog-type').textContent=item.provider.toUpperCase()+' · '+item.kind.toUpperCase();
  $('#dialog-description').textContent=[item.creator,item.description].filter(Boolean).join(' · ');
  $('#license-note').textContent='Playback is provided by the original platform. Availability and account requirements are controlled by '+item.provider+'.';
  $('#quality-select').innerHTML='<option>Original platform quality</option>';
  $('#file-size').textContent=item.provider==='YouTube'?'Official YouTube player':item.provider+' preview';
  $('#download-button').disabled=true;
  $('#download-button').textContent='Download unavailable';
  $('#source-link').href=item.url;
  $('#source-link').textContent=item.provider==='YouTube'?'Watch on YouTube ↗':'Open '+item.provider+' ↗';
  $('#player-wrap').innerHTML=item.previewUrl?'<div class="music-preview"><p>Short preview supplied by Apple iTunes, when available.</p><audio controls preload="none" src="'+esc(item.previewUrl)+'"></audio></div><a href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">Open full track on Apple Music ↗</a>':item.embedUrl?'<iframe class="discovery-embed" src="'+esc(item.embedUrl)+'" title="'+esc(item.title)+'" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" allowfullscreen></iframe>':'<div class="empty-state"><b>Open this '+esc(item.kind)+'</b><p>This result is catalogue information from '+esc(item.provider)+'. ICEBACK does not host or download copyrighted music from this source.</p><a href="'+esc(item.url)+'" target="_blank" rel="noopener noreferrer">Continue to '+esc(item.provider)+' ↗</a></div>';
  $('#media-dialog').showModal();
}

async function details(id){$('.download-controls').hidden=false;const item=state.items.find(x=>x.identifier===id)||state.saved.find(x=>x.identifier===id);if(!item)return;$('#dialog-title').textContent=item.title;$('#dialog-type').textContent=item.type==='audio'?'MUSIC & AUDIO':'MOVIE / VIDEO';$('#dialog-description').textContent=item.description.slice(0,500)||'Open media item from the Internet Archive.';$('#player-wrap').innerHTML='<div class="empty-state"><p>Loading available files and licence…</p></div>';$('#quality-select').innerHTML='';$('#file-size').textContent='Checking';$('#download-button').disabled=true;$('#source-link').href='https://archive.org/details/'+encodeURIComponent(id);$('#media-dialog').showModal();try{const r=await fetch('https://archive.org/metadata/'+encodeURIComponent(id));const meta=await r.json();const m=meta.metadata||{};const licence=m.licenseurl||item.license||'';const permitted=openLicense(licence);const files=(meta.files||[]).filter(f=>{const n=(f.name||'').toLowerCase();return item.type==='audio'?/\.(mp3|ogg|flac|m4a|wav)$/.test(n):/\.(mp4|webm|ogv|m4v)$/.test(n)}).filter(f=>Number(f.size)>0).sort((a,b)=>Number(a.size)-Number(b.size));state.active={...item,licence,permitted};state.files=files;$('#license-note').textContent=permitted?'Licence listed: '+licence+'. Follow attribution and share-alike terms where applicable.':'This item does not expose a licence we can verify as downloadable. You can view the source page, but ICEBACK will not offer a direct download.';$('#download-button').disabled=!permitted||!files.length;$('#download-button').textContent=permitted?'Download ↓':'Download unavailable';if(!files.length){$('#player-wrap').innerHTML='<p class="muted">No supported MP4 or audio file was found for this item.</p>';return}$('#quality-select').innerHTML=files.map((f,i)=>'<option value="'+i+'">'+esc(f.name.split('/').pop())+' · '+size(f.size)+'</option>').join('');$('#quality-select').value=String(state.dataSaver?0:files.length-1);renderPlayer();}catch(e){$('#player-wrap').innerHTML='<p class="muted">Could not inspect this item. Open its original source page to check available formats.</p>';$('#license-note').textContent=e.message}}
function renderPlayer(){if(!state.active||!state.files.length)return;const f=state.files[Number($('#quality-select').value)||0];const url='https://archive.org/download/'+encodeURIComponent(state.active.identifier)+'/'+f.name.split('/').map(encodeURIComponent).join('/');$('#file-size').textContent=size(f.size);$('#player-wrap').innerHTML=state.active.type==='audio'?'<audio controls preload="none" src="'+url+'"></audio>':'<video controls playsinline preload="metadata" src="'+url+'"></video>';$('#download-button').dataset.url=url;$('#download-button').dataset.name=f.name.split('/').pop()}
$('#quality-select').addEventListener('change',renderPlayer);
$('#download-button').addEventListener('click',()=>{if(!state.active?.permitted)return;window.icebackTrackEvent?.('media_download',state.active.title);const url=$('#download-button').dataset.url;if(!url)return;const fileName=$('#download-button').dataset.name||'iceback-media';const ext=(fileName.split('.').pop()||'').toLowerCase();const mimeMap={mp4:'video/mp4',webm:'video/webm',mp3:'audio/mpeg',ogg:'audio/ogg',flac:'audio/flac',m4a:'audio/mp4',wav:'audio/wav',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png'};if(window.ICEBACK?.downloadMedia){window.ICEBACK.downloadMedia(url,fileName,mimeMap[ext]||'application/octet-stream');}else{const a=document.createElement('a');a.href=url;a.download=fileName;a.rel='noopener';document.body.appendChild(a);a.click();a.remove();}state.downloads.unshift({title:state.active.title,url,at:Date.now(),size:$('#file-size').textContent});state.downloads=state.downloads.slice(0,100);localStorage.setItem('iceback-downloads',JSON.stringify(state.downloads));counts()});
$('#results').addEventListener('click',e=>{const suggestion=e.target.closest('[data-suggestion]');if(suggestion){$('#search-input').value=suggestion.dataset.suggestion;search(suggestion.dataset.suggestion,$('#media-type').value);return;}const discovery=e.target.closest('[data-discovery-open]');if(discovery){openDiscovery(discovery.dataset.discoveryOpen);return;}const open=e.target.closest('[data-open]');const save=e.target.closest('[data-save]');if(open)details(open.dataset.open);if(save){const item=state.items.find(x=>x.identifier===save.dataset.save);if(item&&!state.saved.some(x=>x.identifier===item.identifier)){state.saved.unshift(item);localStorage.setItem('iceback-saved',JSON.stringify(state.saved));save.textContent='✓ Saved'}}});
$('#search-panel').addEventListener('submit',e=>{e.preventDefault();search($('#search-input').value,$('#media-type').value)});
$$('[data-query]').forEach(b=>b.addEventListener('click',()=>{$('#search-input').value=b.dataset.query;search(b.dataset.query,$('#media-type').value)}));
$$('[data-focus-search]').forEach(b=>b.addEventListener('click',()=>$('#search-input').focus()));
function showInfo(title,body){$('#info-title').textContent=title;$('#info-body').innerHTML=body;$('#info-dialog').showModal()}
function downloadsView(){showInfo('Your downloads','<p>ICEBACK records the downloads you start here. Your browser or Android device manages the actual files. Open your device Downloads folder to find them; moving files into Gallery may require the Android app and your permission.</p>'+state.downloads.map(x=>'<p><b>'+esc(x.title)+'</b><br>'+esc(x.size)+' · '+new Date(x.at).toLocaleString()+'</p>').join(''))}
function nav(view){if(view==='sports'){location.href='/sports.html';return;}$('#apps-section').hidden=view!=='apps';$('#results-section').hidden=view==='apps';if(view==='apps'){window.renderAppsStore?.();$$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view==='apps'));$('#sidebar').classList.remove('open');return;}$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===view));$('#sidebar').classList.remove('open');if(view==='home'){window.scrollTo({top:0,behavior:'smooth'});return}if(view==='movies'||view==='music'){$('#media-type').value=view==='music'?'music':'video';$('#search-input').focus();$('#search-panel').scrollIntoView({behavior:'smooth'});return}if(view==='downloads'){downloadsView();return}if(view==='saved'){state.items=state.saved;$('#section-title').textContent='Your saved library';$('#result-count').textContent=state.saved.length+' saved items';$('#results').innerHTML=state.saved.length?state.saved.map(card).join(''):'<div class="empty-state"><b>No saved items yet</b><p>Save movies and music to find them here.</p></div>';$('#results-section').scrollIntoView({behavior:'smooth'});return}if(view==='profile'){$('#profile-dialog').showModal();return}if(view==='status'){showInfo('WhatsApp status saver','<p>Only save statuses you own or have permission to keep. WhatsApp does not provide a public API for ICEBACK to read other people’s private status files.</p><ol><li>Open WhatsApp and view a status you are allowed to save.</li><li>Ask the owner to send the original photo or video, or use your phone’s built-in share/save option if available.</li><li>Choose ICEBACK only when sharing a file you have permission to keep.</li></ol><p>The browser version cannot silently access WhatsApp’s private status folder. Native APK support can be added with explicit Android permissions.</p>')}if(view==='vault'){showInfo('Private vault','<p>A secure vault requires native encrypted storage and device authentication. This web version does not pretend that a local PIN or hidden folder is secure. The encrypted vault is planned for the official Android app.</p>')}}
$$('[data-view]').forEach(b=>b.addEventListener('click',()=>nav(b.dataset.view)));
$('#profile-form').addEventListener('submit',e=>{e.preventDefault();profile.name=$('#profile-name').value.trim()||'Guest';profile.bio=$('#profile-bio').value.trim();profile.language=$('#profile-language').value;localStorage.setItem('iceback-profile',JSON.stringify(profile));profilePaint();$('#profile-dialog').close()});
$$('[data-close]').forEach(b=>b.addEventListener('click',()=>$('#'+b.dataset.close).close()));
$('#dialog-close').addEventListener('click',()=>$('#media-dialog').close());$('#media-dialog').addEventListener('close',()=>{$('#player-wrap').innerHTML='';$('.download-controls').hidden=false;});
$('#data-saver').addEventListener('change',e=>{state.dataSaver=e.target.checked;localStorage.setItem('iceback-data-saver',state.dataSaver?'on':'off');dataPaint()});
$('#theme-toggle').addEventListener('click',()=>{document.body.classList.toggle('dark');localStorage.setItem('iceback-theme',document.body.classList.contains('dark')?'dark':'light')});
$('#menu-toggle').addEventListener('click',()=>$('#sidebar').classList.toggle('open'));
$('#clear-cache').addEventListener('click',()=>{if(confirm('Clear ICEBACK temporary saved search and download history? Your actual downloaded files will not be deleted.')){state.downloads=[];state.saved=[];localStorage.removeItem('iceback-downloads');localStorage.removeItem('iceback-saved');counts();alert('ICEBACK temporary records cleared. Actual files were left untouched.')}});
const ICEBACK_SITE_URL='https://iceback-tv.onrender.com/';
const ICEBACK_APK_URL='https://iceback-tv.onrender.com/download.html';
async function shareIceback(includeApk=true){const text='Discover ICEBACK MEDIA — movies, videos and music. Website: '+ICEBACK_SITE_URL+(includeApk?' Android app / APK: '+ICEBACK_APK_URL:'');const data={title:'ICEBACK MEDIA',text,url:includeApk?ICEBACK_APK_URL:ICEBACK_SITE_URL};if(navigator.share){try{await navigator.share(data)}catch(error){if(error?.name!=='AbortError')console.warn('Share unavailable',error)}}else{try{await navigator.clipboard.writeText(text);alert('ICEBACK MEDIA website and Android app links copied.')}catch(_){prompt('Copy these ICEBACK MEDIA links:',text)}}}
$('#share-app').addEventListener('click',()=>shareIceback(true));
$('#share-apk').addEventListener('click',event=>{event.preventDefault();shareIceback(true)});
let deferredInstallPrompt=null;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferredInstallPrompt=event;});
function showAndroidAppPrompt(){const nativeApp=Boolean(window.ICEBACK&&typeof window.ICEBACK.isNativeApp==='function'&&window.ICEBACK.isNativeApp());const android=/Android/i.test(navigator.userAgent);if(!android||nativeApp||sessionStorage.getItem('iceback-app-prompt-dismissed'))return;setTimeout(()=>{const dialog=$('#app-install-prompt');if(dialog&&!dialog.open)dialog.showModal()},1800)}
$('#app-prompt-close')?.addEventListener('click',()=>{$('#app-install-prompt').close();sessionStorage.setItem('iceback-app-prompt-dismissed','1')});
$('#app-prompt-continue')?.addEventListener('click',()=>{$('#app-install-prompt').close();sessionStorage.setItem('iceback-app-prompt-dismissed','1')});
$('#app-prompt-install')?.addEventListener('click',async()=>{if(deferredInstallPrompt){deferredInstallPrompt.prompt();await deferredInstallPrompt.userChoice;deferredInstallPrompt=null;}else{location.href=ICEBACK_APK_URL;}});
showAndroidAppPrompt();
$('#app-year').textContent=new Date().getFullYear();profilePaint();dataPaint();counts();if(!sessionStorage.getItem('iceback-home-loaded')){sessionStorage.setItem('iceback-home-loaded','1');$('#search-input').value='trending African movies music videos action comedy gospel sports';search($('#search-input').value,'all');}if(localStorage.getItem('iceback-theme')==='light')document.body.classList.remove('dark');else document.body.classList.add('dark');if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
