(() => {
  const root=document.querySelector('#iceback-assistant');
  if(!root)return;
  const toggles=root.querySelectorAll('[data-assistant-toggle]');
  const panel=root.querySelector('.assistant-panel');
  const form=root.querySelector('form');
  const input=root.querySelector('input');
  const messages=root.querySelector('.assistant-messages');
  const history=[];
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function add(role,text){const item=document.createElement('div');item.className='assistant-message '+role;item.textContent=text;messages.appendChild(item);messages.scrollTop=messages.scrollHeight;}
  toggles.forEach(toggle=>toggle.addEventListener('click',()=>{panel.hidden=!panel.hidden;if(!panel.hidden)input.focus();}));
  form.addEventListener('submit',async e=>{
    e.preventDefault();const question=input.value.trim();if(!question)return;
    input.value='';add('user',question);history.push({role:'user',content:question});
    const send=form.querySelector('button');send.disabled=true;add('assistant','Thinking…');
    const placeholder=messages.lastElementChild;
    try{
      const response=await fetch('/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:history})});
      const data=await response.json();if(!response.ok)throw new Error(data.error||'AI help unavailable.');
      placeholder.textContent=data.reply;history.push({role:'assistant',content:data.reply});
    }catch(error){placeholder.textContent=error.message;}
    finally{send.disabled=false;messages.scrollTop=messages.scrollHeight;input.focus();}
  });
})();
