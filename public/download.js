if('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
(() => {
  const status=document.getElementById("download-status");
  const apk=document.getElementById("apk-download");
  const details=document.getElementById("apk-details");
  const install=document.getElementById("install-pwa");
  let installPrompt=null;\n  const visitorKey="iceback-visitor-id";let visitorId=localStorage.getItem(visitorKey);if(!visitorId){visitorId=crypto.randomUUID?crypto.randomUUID():"v-"+Math.random().toString(36).slice(2)+Date.now().toString(36);localStorage.setItem(visitorKey,visitorId);}window.icebackTrackEvent=(eventType,label="")=>fetch("/api/analytics/event",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({visitorId,eventType,label,page:location.pathname}),keepalive:true}).catch(()=>{});
  window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();installPrompt=event;install.hidden=false;});
  install.addEventListener("click",async()=>{
    if(installPrompt){installPrompt.prompt();const choice=await installPrompt.userChoice;if(choice?.outcome==="accepted")window.icebackTrackEvent?.("app_install","PWA install");installPrompt=null;return;}
    status.textContent="On Android Chrome, open the ⋮ menu and choose Install app or Add to Home screen. This installs the web app, not an APK.";
  });
  fetch("https://api.github.com/repos/icebackm-max/ICEBACK-TV/releases/latest",{headers:{Accept:"application/vnd.github+json"}})
    .then(r=>{if(!r.ok)throw new Error("No public release yet");return r.json();})
    .then(release=>{
      const asset=(release.assets||[]).find(a=>a.name.toLowerCase().endsWith(".apk")&&!a.name.toLowerCase().includes("debug"));
      if(!asset)throw new Error("Latest release has no signed APK asset");
      apk.href=asset.browser_download_url;apk.hidden=false;apk.addEventListener("click",()=>window.icebackTrackEvent?.("apk_download",asset.name),{once:false});
      details.textContent=(release.name||release.tag_name)+" · "+(asset.size?((asset.size/1048576).toFixed(1)+" MB"):"Size shown by GitHub")+" · Published "+new Date(release.published_at).toLocaleDateString();
      status.textContent="Official signed APK is available. Check the release details before installing.";
      install.textContent="Install web app instead";
    })
    .catch(()=>{status.textContent="The public signed APK is not published yet. You can install the web app now.";details.textContent="The APK download button will appear automatically after ICEBACK publishes a signed Android release.";});
})();