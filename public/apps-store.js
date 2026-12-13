(() => {
  const apps = [
    {name:"VLC for Android",category:"Media",icon:"▶",description:"Play a wide range of local and network video and audio formats.",package:"org.videolan.vlc",license:"GPL-3.0",source:"https://f-droid.org/en/packages/org.videolan.vlc/"},
    {name:"AntennaPod",category:"Podcasts",icon:"♫",description:"Open-source podcast manager with streaming, downloads and playback controls.",package:"de.danoeh.antennapod",license:"GPL-3.0",source:"https://f-droid.org/en/packages/de.danoeh.antennapod/"},
    {name:"Organic Maps",category:"Maps",icon:"⌖",description:"Offline maps and GPS navigation for travel, walking and cycling.",package:"app.organicmaps",license:"Apache-2.0 (with some non-free map assets)",source:"https://f-droid.org/en/packages/app.organicmaps/"},
    {name:"Fossify Gallery",category:"Photos",icon:"▧",description:"Private photo and video gallery with basic editing tools.",package:"org.fossify.gallery",license:"GPL-3.0",source:"https://f-droid.org/en/packages/org.fossify.gallery/"},
    {name:"Breezy Weather",category:"Weather",icon:"☼",description:"Weather forecasts, alerts, air quality and useful widgets.",package:"org.breezyweather",license:"Open source",source:"https://f-droid.org/en/packages/org.breezyweather/"},
    {name:"Material Files",category:"Files",icon:"▤",description:"A clean file manager for browsing and organising files on your device.",package:"me.zhanghai.android.files",license:"GPL-3.0",source:"https://f-droid.org/en/packages/me.zhanghai.android.files/"},
    {name:"F-Droid",category:"App stores",icon:"⬇",description:"Install a trusted catalogue of free and open-source Android applications and receive update notices.",package:"org.fdroid.fdroid",license:"GPL-3.0-or-later",source:"https://f-droid.org/en/packages/org.fdroid.fdroid/"},
    {name:"Privacy Browser",category:"Browsers & privacy",icon:"◉",description:"A privacy-focused browser with controls that minimise data sent to websites.",package:"com.stoutner.privacybrowser.standard",license:"GPL-3.0-or-later",source:"https://f-droid.org/en/packages/com.stoutner.privacybrowser.standard/"},
    {name:"FREE Browser",category:"Browsers & privacy",icon:"◎",description:"Open-source browser with ad blocking, cookie controls and per-site settings.",package:"org.woheller69.browser",license:"GPL-3.0",source:"https://f-droid.org/en/packages/org.woheller69.browser/"},
    {name:"Wikipedia",category:"Education",icon:"W",description:"Read and search Wikipedia articles in hundreds of languages, including offline reading lists.",package:"org.wikipedia",license:"Apache-2.0",source:"https://f-droid.org/en/packages/org.wikipedia/"},
    {name:"Shattered Pixel Dungeon",category:"Games",icon:"✦",description:"A challenging open-source roguelike dungeon-crawling game.",package:"com.shatteredpixel.shatteredpixeldungeon",license:"GPL-3.0",source:"https://f-droid.org/en/packages/com.shatteredpixel.shatteredpixeldungeon/"}
  ];
  const root = document.getElementById("apps-grid");
  if (!root) return;
  const search = document.getElementById("apps-search");
  const categories = document.getElementById("apps-categories");
  const count = document.getElementById("apps-count");
  let active = "All";
  const cats = ["All", ...new Set(apps.map(a => a.category))];
  categories.innerHTML = cats.map(c => '<button type="button" class="category-chip'+(c==="All"?' active':'')+'" data-app-cat="'+c+'">'+c+'</button>').join("");
  function paint() {
    const q = (search.value || "").trim().toLowerCase();
    const found = apps.filter(a => (active==="All" || a.category===active) && (a.name+" "+a.description+" "+a.category+" "+a.package).toLowerCase().includes(q));
    count.textContent = found.length+" apps · Free catalogue";
    root.innerHTML = found.length ? found.map(a => '<article class="media-card app-store-card"><div class="app-store-icon">'+a.icon+'</div><div class="media-card-body"><div class="app-store-tags"><span>FREE</span><span>F-DROID REPO</span></div><h3>'+a.name+'</h3><p>'+a.description+'</p><div class="media-meta"><span>'+a.category+'</span><span>'+a.license+'</span></div><small class="app-package">'+a.package+'</small><a class="primary-btn app-source-link" href="'+a.source+'" target="_blank" rel="noopener noreferrer">View app & download ↗</a></div></article>').join("") : '<div class="empty-state"><b>No apps match that search.</b><p>Try another name or choose All categories.</p></div>';
  }
  categories.addEventListener("click", e => {
    const b=e.target.closest("[data-app-cat]"); if(!b)return;
    active=b.dataset.appCat;
    categories.querySelectorAll("button").forEach(x=>x.classList.toggle("active",x===b));
    paint();
  });
  search.addEventListener("input",paint);
  paint();
  window.renderAppsStore = () => { paint(); document.getElementById("apps-section").scrollIntoView({behavior:"smooth",block:"start"}); };
})();