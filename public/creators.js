const $ = s => document.querySelector(s);
const token = () => localStorage.getItem('iceback-streamer-session') || '';
const headers = () => ({'Content-Type':'application/json',Authorization:'Bearer '+token()});
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function api(url,options={}){const r=await fetch(url,{...options,headers:{...headers(),...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Request failed.');return d;}
async function loadMine(){
 if(!token()){$('#my-submissions').innerHTML='<p class="hint">Please <a href="/streamers.html">sign in to ICEBACK STREAMERS</a> first.</p>';return;}
 try{const d=await api('/api/creator/submissions');$('#my-submissions').innerHTML=d.submissions.map(s=>'<article class="creator-submission"><strong>'+esc(s.title)+'</strong> · '+esc(s.content_type)+'<br><small>Submitted '+new Date(s.created_at).toLocaleString()+' · Status: <b>'+esc(s.status)+'</b></small>'+(s.review_note?'<p>'+esc(s.review_note)+'</p>':'')+'</article>').join('')||'<p class="hint">You have not submitted any titles yet.</p>';}
 catch(e){$('#my-submissions').innerHTML='<p class="hint">'+esc(e.message)+' — <a href="/streamers.html">sign in again</a>.</p>';}
}
$('#creator-form').addEventListener('submit',async e=>{
 e.preventDefault();const form=e.currentTarget;const button=form.querySelector('button[type=submit]');const message=$('#creator-message');
 if(!token()){message.textContent='Please sign in to ICEBACK STREAMERS first.';return;}
 const data=Object.fromEntries(new FormData(form).entries());data.rightsConfirmed=form.elements.rightsConfirmed.checked;
 button.disabled=true;message.textContent='Sending your submission…';
 try{const d=await api('/api/creator/submissions',{method:'POST',body:JSON.stringify(data)});message.textContent=d.message;form.reset();form.elements.category.value='Zimbabwean drama';await loadMine();}
 catch(err){message.textContent=err.message;}
 finally{button.disabled=false;}
});
loadMine();
