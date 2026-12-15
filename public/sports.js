const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const grid=$('#sports-grid'),count=$('#sports-count'),schedule=$('#sports-schedule'),dialog=$('#sports-dialog'),player=$('#sports-player');let hlsInstance=null;
let fixtureStatus='live',selectedTeam=null;
const fixtureList=$('#fixtures-list'),teamResults=$('#team-results');
const escAttr=s=>esc(s).replace(/"/g,'&quot;');
function renderFixtures(fixtures){
 if(!fixtures.length){fixtureList.innerHTML='<div class="sports-empty">No '+fixtureStatus+' fixtures were returned for this filter. Try another status or remove the team filter.</div>';return;}
 fixtureList.innerHTML=fixtures.map(f=>{
  const live=['1H','HT','2H','ET','BT','P','LIVE'].includes(String(f.status).toUpperCase());
  const date=f.date?new Date(f.date).toLocaleString():'Time TBC';
  const hs=f.goals?.home??'-',as=f.goals?.away??'-';
  return '<article class="fixture-card"><div class="fixture-meta"><span>'+esc(f.league?.name||'Football')+' · '+esc(f.league?.country||'')+'</span><span class="fixture-status '+(live?'live':'')+'">'+(live?'● LIVE ': '')+esc(f.statusLong||f.status||'Scheduled')+(f.elapsed!==null&&f.elapsed!==undefined?' '+esc(f.elapsed)+"'":'')+'</span></div><div class="fixture-teams"><div class="fixture-team">'+(f.teams?.home?.logo?'<img loading="lazy" src="'+escAttr(f.teams.home.logo)+'" alt="">':'')+'<span>'+esc(f.teams?.home?.name||'Home')+'</span></div><div class="fixture-score">'+esc(hs)+' : '+esc(as)+'</div><div class="fixture-team">'+(f.teams?.away?.logo?'<img loading="lazy" src="'+escAttr(f.teams.away.logo)+'" alt="">':'')+'<span>'+esc(f.teams?.away?.name||'Away')+'</span></div></div><div class="fixture-sub"><span>'+esc(date)+'</span><span>'+esc(f.league?.round||f.venue||'')+'</span></div></article>';
 }).join('');
}
async function loadFixtures(){
 fixtureList.innerHTML='<div class="sports-empty">Loading '+fixtureStatus+' fixtures…</div>';
 try{
  const params=new URLSearchParams({status:fixtureStatus});if(selectedTeam)params.set('team',selectedTeam.id);
  const r=await fetch('/api/sports/fixtures?'+params.toString());const data=await r.json();if(!r.ok)throw new Error(data.error||'Football data is unavailable.');
  renderFixtures(data.fixtures||[]);$('#fixtures-updated').textContent='Updated '+new Date(data.updatedAt).toLocaleTimeString()+' · API-Football';
 }catch(e){fixtureList.innerHTML='<div class="sports-empty">'+esc(e.message)+'<br>Configure FOOTBALL_API_KEY in Render to activate real fixtures, scores and team search.</div>';}
}
document.querySelectorAll('[data-fixture-status]').forEach(b=>b.addEventListener('click',()=>{fixtureStatus=b.dataset.fixtureStatus;document.querySelectorAll('[data-fixture-status]').forEach(x=>x.classList.toggle('active',x===b));loadFixtures();}));
$('#team-search-form').addEventListener('submit',async e=>{
 e.preventDefault();const q=$('#team-search').value.trim();if(q.length<3){teamResults.textContent='Enter at least 3 characters.';return;}
 teamResults.textContent='Searching teams…';
 try{const r=await fetch('/api/sports/teams?search='+encodeURIComponent(q));const data=await r.json();if(!r.ok)throw new Error(data.error||'Team search failed.');const teams=data.teams||[];teamResults.innerHTML=teams.length?teams.map(t=>'<button class="team-result" type="button" data-team-id="'+escAttr(t.id)+'" data-team-name="'+escAttr(t.name)+'">'+(t.logo?'<img src="'+escAttr(t.logo)+'" alt="">':'')+'<span>'+esc(t.name)+' · '+esc(t.country||'')+'</span></button>').join(''):'No teams found.';}catch(err){teamResults.textContent=err.message;}
});
teamResults.addEventListener('click',e=>{const b=e.target.closest('[data-team-id]');if(!b)return;selectedTeam={id:b.dataset.teamId,name:b.dataset.teamName};$('#team-filter-label').innerHTML='Showing fixtures for <b>'+esc(selectedTeam.name)+'</b> · <button type="button" id="clear-team-filter" style="background:none;border:0;color:#e21b32;cursor:pointer">Clear filter</button>';$('#clear-team-filter').addEventListener('click',()=>{selectedTeam=null;$('#team-filter-label').textContent='';loadFixtures();});loadFixtures();});
async function checkFootballProvider(){try{const r=await fetch('/api/sports/provider-status');const s=await r.json();if(!s.configured)$('#fixtures-updated').textContent='Setup needed: add FOOTBALL_API_KEY in Render';else if(s.valid===false)$('#fixtures-updated').textContent='Football API key rejected · check Render secret';else if(s.valid===true)$('#fixtures-updated').textContent='Football API connected · '+(s.requestsToday??'?')+'/'+(s.dailyLimit??'?')+' requests today';else $('#fixtures-updated').textContent=s.message||'Football API status unavailable';}catch(_){$('#fixtures-updated').textContent='Football data service unavailable';}}

async function loadChannels(){try{const r=await fetch('/api/sports/channels',{headers:{Accept:'application/json'}});const data=await r.json();if(!r.ok)throw new Error(data.error||'Sports channels could not be loaded.');const channels=data.channels||[];count.textContent=channels.length+' approved channel'+(channels.length===1?'':'s');if(!channels.length){grid.innerHTML='<div class="sports-empty">No live sports channels have been published yet.<br>The ICEBACK administrator can add authorised sports streams in the admin dashboard.</div>';return;}grid.innerHTML=channels.map(c=>'<article class="sports-card"><div class="sports-card-art">'+(c.logo_url?'<img loading="lazy" src="'+esc(c.logo_url)+'" alt="">':'🏟️')+'</div><div class="sports-card-body"><h3>'+esc(c.name)+'</h3><p>'+esc(c.description||'Administrator-approved sports channel')+'</p><button type="button" data-watch="'+esc(c.id)+'">Watch live</button><button type="button" style="margin-top:8px;background:transparent;color:var(--text);border:1px solid var(--line)" data-schedule="'+esc(c.id)+'">View schedule</button></div></article>').join('');}catch(e){count.textContent='Unavailable';grid.innerHTML='<div class="sports-empty">'+esc(e.message)+'<br>Please try again later.</div>';}}
async function watch(id){try{const r=await fetch('/api/sports/channels/'+encodeURIComponent(id)+'/play');const data=await r.json();if(!r.ok)throw new Error(data.error||'This channel is not available.');$('#sports-player-title').textContent=data.title;$('#sports-player-note').textContent='Connecting to the authorised live stream…';if(hlsInstance){hlsInstance.destroy();hlsInstance=null;}player.removeAttribute('src');player.load();dialog.showModal();if(/\\.m3u8(?:$|[?#])/i.test(data.playbackUrl)&&window.Hls&&Hls.isSupported()){hlsInstance=new Hls({enableWorker:true});hlsInstance.loadSource(data.playbackUrl);hlsInstance.attachMedia(player);hlsInstance.on(Hls.Events.MANIFEST_PARSED,()=>player.play().catch(()=>{$('#sports-player-note').textContent='Press play to start the live stream.';}));hlsInstance.on(Hls.Events.ERROR,(_event,info)=>{if(info.fatal)$('#sports-player-note').textContent='This live stream could not be played in this browser. Check the stream URL, CORS settings and broadcaster permissions.';});}else{player.src=data.playbackUrl;const p=player.play();if(p&&p.catch)p.catch(()=>{$('#sports-player-note').textContent='Press play to start. Some streams require a supported browser or device.';});}}catch(e){schedule.textContent=e.message;}}
async function showSchedule(id){schedule.textContent='Loading schedule…';try{const r=await fetch('/api/sports/channels/'+encodeURIComponent(id)+'/schedule');const data=await r.json();if(!r.ok)throw new Error(data.error||'Schedule unavailable.');const rows=data.programmes||[];schedule.innerHTML=rows.length?'<div class="sports-schedule">'+rows.map(p=>'<div class="sports-programme"><b>'+esc(p.title)+'</b><time>'+new Date(p.starts_at).toLocaleString()+'</time></div>').join('')+'</div>':'No programme schedule has been published for this channel yet.';}catch(e){schedule.textContent=e.message;}}
grid.addEventListener('click',e=>{const w=e.target.closest('[data-watch]'),s=e.target.closest('[data-schedule]');if(w)watch(w.dataset.watch);if(s)showSchedule(s.dataset.schedule);});
$('#sports-close').addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>{player.pause();if(hlsInstance){hlsInstance.destroy();hlsInstance=null;}player.removeAttribute('src');player.load();});checkFootballProvider();loadFixtures();loadChannels();setInterval(()=>{if(fixtureStatus==='live')loadFixtures();},60000);

// Official free video feeds: verified publisher RSS plus the optional ScoreBat free archive feed.
const videoGrid=$('#football-video-grid'),videoDialog=$('#sports-video-dialog'),videoFrame=$('#sports-video-frame');
let videoCategory='all';
function renderOfficialVideos(videos){
 if(!videos.length){videoGrid.innerHTML='<div class="sports-empty">No videos are available in this category right now. Try another category or visit the official live destinations below.</div>';return;}
 videoGrid.innerHTML=videos.map(v=>'<article class="video-card">'+(v.thumbnail?'<img class="video-thumb" loading="lazy" src="'+escAttr(v.thumbnail)+'" alt="">':'<div class="video-thumb"></div>')+'<div class="video-card-body"><h3>'+esc(v.title)+'</h3><p>'+esc(v.publisher||v.provider)+' · '+esc(v.category)+' · '+(v.publishedAt?new Date(v.publishedAt).toLocaleDateString():'Official source')+'</p><button type="button" data-play-official-video="'+escAttr(v.embedUrl)+'" data-video-title="'+escAttr(v.title)+'" data-video-provider="'+escAttr(v.provider)+'">Watch video</button> <a href="'+escAttr(v.sourceUrl)+'" target="_blank" rel="noopener noreferrer">Source ↗</a></div></article>').join('');
}
async function loadOfficialVideos(){
 videoGrid.innerHTML='<div class="sports-empty">Loading official videos…</div>';
 try{
  const r=await fetch('/api/sports/videos?category='+encodeURIComponent(videoCategory),{headers:{Accept:'application/json'}});
  const data=await r.json();if(!r.ok)throw new Error(data.error||'Official video feeds are unavailable.');
  renderOfficialVideos(data.videos||[]);
  $('#videos-updated').textContent='Updated '+new Date(data.updatedAt).toLocaleTimeString();
  const sourceNames=(data.sources||[]).map(s=>s.provider+(s.configured===false?' (optional setup)':'')).join(' · ');
  $('#video-source-note').textContent=(sourceNames||'Official publisher feeds')+(data.errors?.length?' · '+data.errors.join(' '):'')+' · '+(data.liveNote||'');
 }catch(e){videoGrid.innerHTML='<div class="sports-empty">'+esc(e.message)+'</div>';}
}
document.querySelectorAll('[data-video-category]').forEach(button=>button.addEventListener('click',()=>{
 videoCategory=button.dataset.videoCategory;
 document.querySelectorAll('[data-video-category]').forEach(item=>item.classList.toggle('active',item===button));
 loadOfficialVideos();
}));
videoGrid.addEventListener('click',event=>{
 const button=event.target.closest('[data-play-official-video]');if(!button)return;
 try{
  const url=new URL(button.dataset.playOfficialVideo);
  if(!['www.youtube-nocookie.com','www.scorebat.com'].includes(url.hostname))throw new Error('This video provider is not approved for embedded playback.');
  $('#sports-video-title').textContent=button.dataset.videoTitle||'Match video';
  $('#sports-video-provider').textContent='Provided by '+(button.dataset.videoProvider||'the original publisher')+'. Playback restrictions are controlled by the publisher.';
  videoFrame.src=url.href;videoDialog.showModal();
 }catch(error){$('#video-source-note').textContent=error.message;}
});
$('#sports-video-close').addEventListener('click',()=>videoDialog.close());
videoDialog.addEventListener('close',()=>{videoFrame.src='about:blank';});

// Live streams are discovered from the verified publisher allowlist and played in ICEBACK's player.
const officialLiveGrid=$('#official-live-grid');
async function loadOfficialLiveStreams(){
 const target=officialLiveGrid;
 try{
  const r=await fetch('/api/sports/live-videos',{headers:{Accept:'application/json'}});
  const data=await r.json();
  if(!r.ok)throw new Error(data.error||'Official live broadcasts are unavailable.');
  const videos=data.videos||[];
  const cards=videos.map(v=>'<article class="video-card"><img class="video-thumb" loading="lazy" src="'+escAttr(v.thumbnail)+'" alt=""><div class="video-card-body"><h3><span class="fixture-status live">● LIVE</span> '+esc(v.title)+'</h3><p>'+esc(v.publisher)+' · Official live broadcast</p><button type="button" data-play-live-video="'+escAttr(v.embedUrl)+'" data-live-title="'+escAttr(v.title)+'" data-live-provider="'+escAttr(v.publisher)+'">Watch inside ICEBACK</button> <a href="'+escAttr(v.sourceUrl)+'" target="_blank" rel="noopener noreferrer">Official source ↗</a></div></article>').join('');
  const publishers=(data.publishers||[]).map(p=>'<a class="live-destination" href="'+escAttr(p.channelUrl)+'" target="_blank" rel="noopener noreferrer"><h3>'+esc(p.publisher)+'</h3><p>'+esc(p.region)+' · Official publisher channel</p><span>Check live broadcasts ↗</span></a>').join('');
  target.innerHTML=(cards||'<div class="sports-empty">'+esc(data.message||'No official free live broadcasts are available right now.')+'</div>')+publishers;
  if(data.message)$('#official-live-note').textContent=data.message;
 }catch(error){target.innerHTML='<div class="sports-empty">'+esc(error.message)+'</div>';}
}
officialLiveGrid.addEventListener('click',event=>{
 const button=event.target.closest('[data-play-live-video]');if(!button)return;
 try{
  const url=new URL(button.dataset.playLiveVideo);
  if(url.hostname!=='www.youtube-nocookie.com')throw new Error('This publisher is not approved for embedded playback.');
  $('#sports-video-title').textContent=button.dataset.liveTitle||'Live football';
  $('#sports-video-provider').textContent='Official live broadcast by '+(button.dataset.liveProvider||'publisher')+'. If embedding is disabled or the stream is region-restricted, use the official source link.';
  videoFrame.src=url.href+'?autoplay=1';
  videoDialog.showModal();
 }catch(error){$('#official-live-note').textContent=error.message;}
});

async function loadLiveDestinations(){
 const target=$('#football-live-destinations');
 try{
  const r=await fetch('/api/sports/live-destinations');const data=await r.json();if(!r.ok)throw new Error(data.error||'Live destinations unavailable.');
  target.innerHTML=(data.destinations||[]).map(item=>'<article class="live-destination"><h3>'+esc(item.name)+'</h3><p>'+esc(item.description)+'</p><a href="'+escAttr(item.url)+'" target="_blank" rel="noopener noreferrer">Open official source ↗</a><p>'+esc(item.kind)+'</p></article>').join('');
 }catch(error){target.innerHTML='<div class="sports-empty">'+esc(error.message)+'</div>';}
}
loadOfficialVideos();loadOfficialLiveStreams();loadLiveDestinations();
