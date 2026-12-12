const $=s=>document.querySelector(s);
let paymentOptions=null;
async function api(url,options={}){const r=await fetch(url,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Request failed.');return d;}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function load(){try{paymentOptions=await api('/api/payments/options');$('#package').innerHTML='<option value="">Choose a package</option>'+paymentOptions.packages.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' — '+esc(p.currency)+' '+Number(p.price).toFixed(2)+' / '+p.duration_days+' days · '+p.max_devices+' TVs</option>').join('');$('#load-message').textContent=paymentOptions.packages.length?'Select a package and payment method below.':'No packages are available yet. ICEBACK TV must configure a price first.';$('#method').querySelector('[value="ecocash"]').disabled=!paymentOptions.methods.ecocash.enabled;$('#method').querySelector('[value="onemoney"]').disabled=!paymentOptions.methods.onemoney.enabled;}catch(e){$('#load-message').textContent=e.message;}}
async function showInstructions(){
  const method=$('#method').value,box=$('#instructions');
  const selected=paymentOptions?.packages.find(p=>String(p.id)===$('#package').value);
  if(!method||!paymentOptions?.methods?.[method]?.enabled){box.hidden=true;return;}
  box.hidden=false;box.textContent='Loading secure payment instructions…';
  try{
    const data=await api('/api/payments/instructions/'+encodeURIComponent(method));
    box.innerHTML='<strong>Pay using '+(method==='ecocash'?'EcoCash':'OneMoney')+'</strong><p>Send <b>'+(selected?esc(selected.currency)+' '+Number(selected.price).toFixed(2):'the selected package amount')+'</b> to:</p><b>'+esc(data.number)+'</b><br><span>'+esc(data.accountName||'Account name not yet supplied')+'</span><p class="muted">Use the transaction reference from your successful payment receipt in the form. Never share your wallet PIN or OTP.</p>';
  }catch(e){box.textContent=e.message;}
}
$('#method').addEventListener('change',showInstructions);
$('#package').addEventListener('change',showInstructions);
$('#payment-form').addEventListener('submit',async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button[type="submit"]');const data=Object.fromEntries(new FormData(e.currentTarget).entries());data.packageId=Number(data.packageId);button.disabled=true;$('#pay-message').textContent='Submitting your payment reference…';try{const result=await api('/api/payments/orders',{method:'POST',body:JSON.stringify(data)});$('#pay-message').textContent='Order #'+result.order.id+' submitted. '+result.message;e.currentTarget.reset();showInstructions();}catch(err){$('#pay-message').textContent=err.message;}finally{button.disabled=false;}});
load();