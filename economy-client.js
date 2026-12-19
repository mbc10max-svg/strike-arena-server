/* Shared STRIKE ARENA store client. */
(function(){
'use strict';
var TOKEN_KEY='sa_economy_session_v1',token='',state=null,catalog=[],offers=[],storeAds=[],busy=false;
function el(id){return document.getElementById(id);}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function api(path,method,body){var base=window.SA_API_BASE||'https://strike-arena-server-hj8f.onrender.com';return fetch(new URL(path,base).toString(),{method:method||'GET',headers:Object.assign({'Content-Type':'application/json'},token?{Authorization:'Bearer '+token}:{}),body:body?JSON.stringify(body):undefined}).then(function(r){return r.json().catch(function(){return {};}).then(function(d){if(!r.ok)throw new Error(d.error||'تعذر الاتصال بالخادم');return d;});});}
var STARTER_ITEMS=['weapon:vanguard','character:kaen','dance:moonwalk','dance:chill','outfit:shadow','armor:light','wskin:obsidian'];
function owned(kind,id){var normalized=kind==='char'?'character':kind;var key=normalized+':'+id;return state?state.inventory.indexOf(key)>=0:STARTER_ITEMS.indexOf(key)>=0;}
function applyLoadout(){if(typeof settings==='undefined'||!state)return;if(!owned('weapon',settings.classId))settings.classId='vanguard';if(!owned('character',settings.characterId))settings.characterId='kaen';if(!owned('dance',settings.danceId))settings.danceId='moonwalk';if(!owned('outfit',settings.outfitId))settings.outfitId='shadow';if(!owned('armor',settings.armorSkinId))settings.armorSkinId='light';if(!owned('wskin',settings.weaponSkinId))settings.weaponSkinId='obsidian';}
function ensureWalletTop(){
 var host=document.querySelector('.menu-top-right');if(!host)return null;
 var chip=el('sa-e-top-wallet');
 if(!chip){
  chip=document.createElement('div');chip.id='sa-e-top-wallet';chip.setAttribute('aria-label','رصيد الذهب والماس');
  chip.innerHTML='<span class="sa-wallet-currency"><i>🪙</i><b id="sa-top-gold">—</b><button type="button" class="sa-wallet-plus" aria-label="فتح متجر الذهب">+</button></span><span class="sa-wallet-currency"><i>💎</i><b id="sa-top-diamonds">—</b><button type="button" class="sa-wallet-plus" aria-label="فتح متجر الماس">+</button></span>';Array.prototype.forEach.call(chip.querySelectorAll('.sa-wallet-plus'),function(b){b.addEventListener('click',function(ev){ev.preventDefault();ev.stopPropagation();open();});});
  chip.style.cssText='display:inline-flex;flex:0 0 auto;gap:6px;align-items:center;padding:6px 8px;border:1px solid #334b68;border-radius:10px;background:linear-gradient(135deg,#10243a,#111a30);color:#e8f2ff;font-size:12px;font-weight:900;white-space:nowrap;direction:ltr;box-shadow:0 4px 14px #0004';
  host.parentNode.insertBefore(chip,host);
 }
 return chip;
}
function syncWalletTop(){
 ensureWalletTop();if(!state)return;
 var g=Number(state.wallet.gold||0),d=Number(state.wallet.diamonds||0);
 if(el('menuCoinAmount'))el('menuCoinAmount').textContent=g.toLocaleString();
 if(el('storeCoinBalance'))el('storeCoinBalance').textContent=g.toLocaleString();
 if(el('sa-top-gold'))el('sa-top-gold').textContent=g.toLocaleString();
 if(el('sa-top-diamonds'))el('sa-top-diamonds').textContent=d.toLocaleString();
}
function toast(msg){var e=el('sa-economy-toast');if(!e){e=document.createElement('div');e.id='sa-economy-toast';document.body.appendChild(e);}e.textContent=msg;e.classList.add('show');setTimeout(function(){e.classList.remove('show');},2300);}
function styles(){
 if(el('sa-economy-style'))return;
 var s=document.createElement('style');s.id='sa-economy-style';
 s.textContent='#sa-economy-store{position:fixed;inset:0;z-index:10050;background:rgba(2,6,14,.96);backdrop-filter:blur(12px);display:none;overflow:auto;padding:20px;box-sizing:border-box;color:#f4f7fb;font-family:inherit}#sa-economy-store.open{display:block}#sa-economy-store .head{max-width:1180px;margin:0 auto 18px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}#sa-economy-store h2{margin:0;font-size:28px}#sa-economy-store .wallet{display:flex;gap:8px;flex-wrap:wrap}#sa-economy-store .wallet span{background:#101b2c;border:1px solid #263b58;border-radius:10px;padding:10px 13px}#sa-economy-store button{border:1px solid #38506d;border-radius:10px;padding:10px 14px;background:#14243a;color:#fff;font:inherit;font-weight:800;cursor:pointer}#sa-economy-store button.active,#sa-economy-store button.primary{background:#087eaa;border-color:#159dcc}#sa-economy-store button:disabled{opacity:.5}#sa-economy-store .body{max-width:1180px;margin:auto}#sa-economy-store .tabs{display:flex;gap:8px;margin:16px 0;flex-wrap:wrap}#sa-economy-store .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px}#sa-economy-store .item{background:linear-gradient(145deg,#101b2c,#0b1320);border:1px solid #253c58;border-radius:14px;padding:14px;min-height:125px;display:flex;flex-direction:column;gap:8px}#sa-economy-store .item p{margin:0;color:#aab8ca;flex:1;font-size:13px}#sa-economy-store .price{color:#f7d77d;font-weight:900}#sa-economy-store .offers{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0}#sa-economy-store .offer{padding:12px;border:1px solid #8c6a27;background:#2a2112;border-radius:10px}#sa-economy-store .note{color:#9baec4;font-size:12px}#sa-economy-store .close{background:#351a22}#sa-economy-toast{position:fixed;z-index:11000;bottom:24px;left:50%;transform:translate(-50%,20px);opacity:0;pointer-events:none;background:#111e30;color:white;padding:12px 18px;border:1px solid #45617e;border-radius:12px;transition:.2s}#sa-economy-toast.show{opacity:1;transform:translate(-50%,0)}#sa-economy-open{background:#0e293b!important;color:#fff!important;border:1px solid #2d90ba!important;border-radius:10px!important;padding:8px 13px!important;font-weight:900!important}@media(max-width:620px){#sa-economy-store .grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:390px){#sa-economy-store .grid{grid-template-columns:1fr}}';
 s.textContent += '#sa-e-top-wallet .sa-wallet-currency{display:inline-flex;align-items:center;gap:4px;padding:3px 5px;border-radius:7px;background:#081321;border:1px solid #263c58}#sa-e-top-wallet .sa-wallet-currency:first-child{color:#f5d477}#sa-e-top-wallet .sa-wallet-currency:last-child{color:#a9d9ff}#sa-e-top-wallet i{font-style:normal;font-size:13px}#sa-e-top-wallet b{font-variant-numeric:tabular-nums;font-size:11px}@media(max-width:880px){.menu-top{height:auto!important;min-height:62px;flex-wrap:wrap;gap:6px;padding:7px 12px!important}.menu-top-right{gap:4px!important;flex:1 1 auto;justify-content:flex-end}.menu-top-right .icon-btn{width:32px;height:32px}#sa-e-top-wallet{padding:4px 5px!important;gap:3px!important;margin-inline-start:auto}#sa-e-top-wallet .sa-wallet-currency{padding:2px 3px;gap:2px}#sa-e-top-wallet .sa-wallet-currency b{font-size:10px!important}}@media(max-width:380px){.menu-top-right{flex-basis:100%;justify-content:flex-end}.menu-top{row-gap:4px}}';
 s.textContent += '#sa-e-top-wallet .sa-wallet-plus{width:18px;height:18px;display:inline-grid;place-items:center;border:1px solid #54718f;border-radius:50%;background:#18344d;color:#fff;font:900 13px/1 Arial;cursor:pointer;padding:0}#sa-e-top-wallet .sa-wallet-plus:hover{background:#087eaa;border-color:#48c7f4}#sa-e-top-wallet .sa-wallet-currency{min-height:27px}';
 s.textContent += '@media(min-width:821px){#mapModal .modal-card.wide{width:min(980px,96vw);max-height:calc(100dvh - 36px);overflow-y:auto}#mapModal .map-cards{grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}#mapModal .map-thumb{height:82px}#mapModal .map-card{padding:8px;gap:5px}}@media(min-width:821px) and (max-height:760px){#mapModal .map-thumb{height:62px}#mapModal .map-card span{font-size:10px}}';
 s.textContent += '@media(min-width:821px) and (max-height:900px){#menu .menu-main{overflow:hidden!important;padding-top:10px!important;padding-bottom:8px!important;gap:12px!important;align-items:center}#menu .menu-left,#menu .menu-right{zoom:.88}}@media(min-width:821px) and (max-height:760px){#menu .menu-left,#menu .menu-right{zoom:.78}#menu .menu-main{padding-left:22px!important;padding-right:22px!important}}';
 s.textContent += '#sa-economy-store .item{overflow:hidden;position:relative;padding:12px;background:linear-gradient(155deg,#14243a 0%,#0b1422 72%);border-color:#2d4867;box-shadow:0 10px 28px #0005;transition:transform .18s,border-color .18s}#sa-economy-store .item:hover{transform:translateY(-3px);border-color:#45b9ef}#sa-economy-store .item-weapon{--item-glow:#f3b94d}#sa-economy-store .item-character{--item-glow:#43c9f4}#sa-economy-store .item-dance{--item-glow:#b18aff}#sa-economy-store .item-armor{--item-glow:#6ee7b7}#sa-economy-store .item-wskin{--item-glow:#fb7185}#sa-economy-store .item-visual{height:142px;position:relative;overflow:hidden;display:grid;place-items:center;border-radius:11px;background:radial-gradient(ellipse at 50% 42%,color-mix(in srgb,var(--item-glow,#54b9ed) 34%,transparent),transparent 66%),linear-gradient(145deg,#1c3550,#0a1320 75%);border:1px solid color-mix(in srgb,var(--item-glow,#54b9ed) 48%,#253c58);box-shadow:inset 0 0 28px #0007}#sa-economy-store .item-visual img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}#sa-economy-store .visual-fallback{display:none;font-size:66px;filter:drop-shadow(0 8px 12px #0009)}#sa-economy-store .item-visual.no-image .visual-fallback{display:block}#sa-economy-store .item h3{font-size:15px;letter-spacing:.1px}#sa-economy-store .price-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:34px;padding:5px 8px;border:1px solid #2b425d;border-radius:9px;background:#07111f}#sa-economy-store .price{color:#f7d77d;font-weight:900;font-variant-numeric:tabular-nums}#sa-economy-store .price.diamond{color:#a9e6ff}#sa-economy-store .currency-chip{font-size:10px;font-weight:900;padding:4px 7px;border-radius:7px;background:#403516;color:#ffe08a;white-space:nowrap}#sa-economy-store .currency-chip.diamond{background:#12364c;color:#a9e6ff}#sa-economy-store .item button{margin-top:2px;background:linear-gradient(100deg,#087eaa,#12527a);border-color:#2aa9db}#sa-economy-store .offer{min-width:190px;flex:1 1 220px;max-width:300px;overflow:hidden}#sa-economy-store .offer-art{height:100px;display:grid;place-items:center;font-size:48px;border-radius:8px;margin-bottom:9px;background:linear-gradient(135deg,#43351b,#17283a);border:1px solid #7c642d}#sa-daily-calendar{position:fixed;inset:0;z-index:11020;display:none;place-items:center;padding:16px;background:#020711eF;backdrop-filter:blur(10px);color:#fff;font-family:inherit}#sa-daily-calendar.open{display:grid}#sa-daily-calendar .panel{width:min(760px,100%);max-height:92vh;overflow:auto;background:linear-gradient(145deg,#14263d,#091321);border:1px solid #426487;border-radius:20px;padding:20px;box-shadow:0 24px 90px #000b}#sa-daily-calendar .days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;margin:18px 0}#sa-daily-calendar .day{min-height:118px;padding:9px 4px;border:1px solid #314a67;border-radius:12px;text-align:center;background:#0b1727;display:flex;flex-direction:column;align-items:center;justify-content:space-between}#sa-daily-calendar .day.current{border:2px solid #36b8f3;background:#12324a;box-shadow:0 0 18px #16a6e744}#sa-daily-calendar .day.done{border-color:#4d9d79;background:#102b25}#sa-daily-calendar .day .gift{font-size:26px}#sa-daily-calendar .day small{font-size:10px;color:#aebfd3}#sa-daily-calendar button{border:1px solid #378db6;border-radius:10px;padding:11px 18px;background:#087eaa;color:white;font:inherit;font-weight:900;cursor:pointer}#sa-daily-calendar button:disabled{opacity:.55;cursor:default}@media(max-width:560px){#sa-daily-calendar{padding:7px}#sa-daily-calendar .panel{padding:12px;border-radius:14px}#sa-daily-calendar .days{gap:4px}#sa-daily-calendar .day{min-height:94px;padding:6px 1px}#sa-daily-calendar .day .gift{font-size:20px}#sa-daily-calendar .day small{font-size:8px}}';
 document.head.appendChild(s);
}
function modal(){
 if(el('sa-economy-store'))return;
 var e=document.createElement('section');e.id='sa-economy-store';e.innerHTML='<div class="head"><div><small style="color:#6acdf4;font-weight:900">STRIKE ARENA / STORE</small><h2>المتجر</h2></div><div id="sa-e-wallet" class="wallet"></div><div><button id="sa-e-daily" class="primary">المكافأة اليومية</button> <button id="sa-e-close" class="close">إغلاق ✕</button></div></div><div class="body"><div id="sa-e-offers" class="offers"></div><div class="tabs"><button data-kind="weapon" class="active">الأسلحة</button><button data-kind="character">الشخصيات</button><button data-kind="dance">الرقصات</button><button data-kind="outfit">الأزياء</button><button data-kind="armor">الدروع</button><button data-kind="wskin">طلاء الأسلحة</button></div><div id="sa-e-grid" class="grid"></div><p class="note">المشتريات محفوظة على الخادم لهذا اللاعب وهذا الجهاز.</p></div>';
 document.body.appendChild(e);
 el('sa-e-close').onclick=function(){e.classList.remove('open');};
 el('sa-e-daily').onclick=function(){showDailyCalendar(false);};
 Array.prototype.forEach.call(e.querySelectorAll('[data-kind]'),function(b){b.onclick=function(){Array.prototype.forEach.call(e.querySelectorAll('[data-kind]'),function(x){x.classList.toggle('active',x===b);});render(b.dataset.kind);};});
}
function wallet(){return '<span>🪙 الذهب <b>'+Number(state.wallet.gold||0).toLocaleString()+'</b></span><span>💎 الماس <b>'+Number(state.wallet.diamonds||0).toLocaleString()+'</b></span>';}
function render(kind){
 var root=el('sa-e-grid');if(!root||!state)return;
 var rows=catalog.filter(function(x){return x.kind===kind;});
 root.innerHTML=rows.map(function(x){
  var yes=owned(x.kind,x.id),selected=(kind==='weapon'&&typeof settings!=='undefined'&&settings.classId===x.id)||(kind==='character'&&typeof settings!=='undefined'&&settings.characterId===x.id)||(kind==='dance'&&typeof settings!=='undefined'&&settings.danceId===x.id)||(kind==='outfit'&&typeof settings!=='undefined'&&settings.outfitId===x.id)||(kind==='armor'&&typeof settings!=='undefined'&&settings.armorSkinId===x.id)||(kind==='wskin'&&typeof settings!=='undefined'&&settings.weaponSkinId===x.id);
  var price=x.price===0?'مجاني':(x.currency==='diamond'?'💎 ':'🪙 ')+Number(x.price).toLocaleString();
  var action=yes?(selected?'مجهّز ✓':'استخدم'):'شراء';
  var art=kind==='weapon'?'⚔️':kind==='character'?'🥷':kind==='dance'?'🕺':kind==='armor'?'🛡️':kind==='wskin'?'🎯':'🎖️';var artHtml=x.imageUrl?'<div class="item-visual"><img src="'+esc(x.imageUrl)+'" alt="'+esc(x.name)+'" loading="lazy" onerror="this.parentNode.classList.add(\'no-image\');this.remove()"><span class="visual-fallback">'+art+'</span></div>':'<div class="item-visual no-image"><span class="visual-fallback">'+art+'</span></div>';var currency=x.currency==='diamond'?'diamond':'gold';var currencyLabel=x.currency==='diamond'?'💎 ألماس':'🪙 ذهب';return '<article class="item item-'+esc(kind)+'">'+artHtml+'<h3>'+esc(x.name)+'</h3><p>'+(kind==='weapon'?'سلاح قتالي':kind==='character'?'شخصية قتالية':kind==='dance'?'رقصة':kind==='armor'?'درع قتالي':kind==='wskin'?'مظهر سلاح':'عنصر تجميلي')+'</p><div class="price-row"><span class="price '+currency+'">'+(yes?'مملوك ✓':(x.price===0?'مجاني':Number(x.price).toLocaleString()))+'</span>'+(yes||x.price===0?'':'<span class="currency-chip '+currency+'">'+currencyLabel+'</span>')+'</div><button data-kind="'+esc(kind)+'" data-id="'+esc(x.id)+'" '+(selected?'disabled':'')+'>'+action+'</button></article>';
 }).join('')||'<p>لا توجد عناصر.</p>';
 el('sa-e-wallet').innerHTML=wallet();syncWalletTop();
 Array.prototype.forEach.call(root.querySelectorAll('button[data-id]'),function(b){b.onclick=function(){choose(b.dataset.kind,b.dataset.id);};});
}
function showOffers(){
 var root=el('sa-e-offers');if(!root)return;
 root.innerHTML=offers.map(function(o){var art=o.itemkind==='weapon'?'⚔️':o.itemkind==='character'?'🥷':o.itemkind==='armor'?'🛡️':'🎁';var media=o.imageUrl?'<img src="'+esc(o.imageUrl)+'" alt="'+esc(o.title)+'" style="width:100%;height:100px;object-fit:cover;border-radius:8px">':'<div class="offer-art">'+art+'</div>';return '<div class="offer">'+media+'<b>'+esc(o.title)+'</b><p>'+esc(o.description||'عرض محدود')+'</p><small>'+(o.currency==='diamond'?'💎':'🪙')+' '+Number(o.price).toLocaleString()+'</small><p><button data-offer-kind="'+esc(o.itemkind)+'" data-offer-id="'+esc(o.itemid)+'">شراء العرض</button></p></div>';}).join('');
 storeAds.forEach(function(a){
  var box=document.createElement('div');box.className='offer';var media='';
  if(a.mediaUrl)media=a.mediaType==='video'?'<video src="'+esc(a.mediaUrl)+'" muted autoplay loop playsinline style="width:100%;max-height:120px;object-fit:cover;border-radius:8px"></video>':'<img src="'+esc(a.mediaUrl)+'" alt="" style="width:100%;max-height:120px;object-fit:cover;border-radius:8px">';
  box.innerHTML=media+'<b>'+esc(a.title)+'</b><p>'+esc(a.body||'')+'</p>'+(a.linkUrl?'<a href="'+esc(a.linkUrl)+'" target="_blank" rel="noopener noreferrer">'+esc(a.buttonText||'اعرف المزيد')+'</a>':'');
  root.appendChild(box);
 });
 Array.prototype.forEach.call(root.querySelectorAll('button[data-offer-kind]'),function(b){b.onclick=function(){choose(b.dataset.offerKind,b.dataset.offerId);};});
}
function choose(kind,id){
 if(busy||!state)return;
 var item=catalog.find(function(x){return x.kind===kind&&x.id===id;});if(!item)return;
 if(owned(kind,id)){
  try{
   if(kind==='weapon'&&typeof settings!=='undefined'){settings.classId=id;persist();if(typeof renderClasses==='function')renderClasses();if(typeof updateMenu==='function')updateMenu();if(typeof setShowroomClass==='function')setShowroomClass(id);}
   if(kind==='character'&&typeof selectCharacter==='function')selectCharacter(id);
   if(kind==='dance'&&typeof settings!=='undefined'){settings.danceId=id;persist();if(typeof syncMenuDanceDock==='function')syncMenuDanceDock();}
   if(kind==='outfit'&&typeof settings!=='undefined'){settings.outfitId=id;persist();if(typeof syncAvatarUI==='function')syncAvatarUI();}
   if(kind==='armor'&&typeof settings!=='undefined'){settings.armorSkinId=id;persist();}
   if(kind==='wskin'&&typeof settings!=='undefined'){settings.weaponSkinId=id;persist();}
   render(kind);toast('تم تجهيز العنصر.');
  }catch(e){toast('تعذر تجهيز العنصر.');}
  return;
 }
 busy=true;
 api('/api/economy/purchase','POST',{kind:kind,id:id}).then(function(d){
  state={playerId:d.playerId,wallet:d.wallet,inventory:d.inventory};syncWalletTop();
  if(typeof settings!=='undefined'){if(!owned('weapon',settings.classId))settings.classId='vanguard';if(!owned('character',settings.characterId))settings.characterId='kaen';try{persist();}catch(e){}}
  render(kind);try{if(typeof renderClasses==='function')renderClasses();if(typeof renderCharacters==='function')renderCharacters();}catch(e){}toast('تم شراء '+item.name+'.');
 }).catch(function(e){toast(e.message);}).finally(function(){busy=false;});
}
var DAILY_REWARDS=[{gold:120,diamonds:3},{gold:160,diamonds:0},{gold:200,diamonds:0},{gold:250,diamonds:5},{gold:300,diamonds:0},{gold:400,diamonds:0},{gold:600,diamonds:12}];
function dailyStatus(){return api('/api/economy/daily-status').catch(function(){return {claimedToday:false,nextDay:1,streakDay:0};});}
function showDailyCalendar(autoOpen){
 if(!state)return;
 var wrap=el('sa-daily-calendar');
 if(!wrap){wrap=document.createElement('section');wrap.id='sa-daily-calendar';document.body.appendChild(wrap);}
 wrap.classList.add('open');wrap.innerHTML='<div class="panel"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><div><small style="color:#65d7ff;font-weight:900">STRIKE ARENA / LOGIN REWARDS</small><h2 style="margin:5px 0">مكافآت تسجيل الدخول</h2></div><button type="button" id="sa-daily-close" style="background:#26384c;border-color:#526b83">✕</button></div><p style="color:#b8c9dc;margin:8px 0">ادخل كل يوم لتحصل على مكافأة أكبر. اليوم السابع يحمل الجائزة الكبرى.</p><div class="days" id="sa-daily-days"></div><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><span id="sa-daily-status" style="color:#b7c9dc;font-size:13px">جارٍ تحميل المكافآت...</span><button id="sa-daily-claim" type="button">استلام مكافأة اليوم</button></div></div>';
 el('sa-daily-close').onclick=function(){wrap.classList.remove('open');};
 dailyStatus().then(function(d){
  var next=Number(d.nextDay||1),claimed=!!d.claimedToday;
  var days=el('sa-daily-days');
  days.innerHTML=DAILY_REWARDS.map(function(r,i){var n=i+1,done=n<=Number(d.streakDay||0)&&(!claimed||n!==next),current=n===next;return '<div class="day '+(done?'done ':'')+(current?'current':'')+'"><b>اليوم '+n+'</b><span class="gift">'+(done?'✅':n===7?'🏆':'🎁')+'</span><small>🪙 '+r.gold+(r.diamonds?' · 💎 '+r.diamonds:'')+'</small><small>'+(done?'تم الاستلام':current?(claimed?'تم استلام اليوم':'مكافأة اليوم'):'قادماً')+'</small></div>';}).join('');
  el('sa-daily-status').textContent=claimed?'استلمت مكافأة اليوم. عد غداً للحصول على اليوم التالي.':'مكافأة اليوم '+next+' جاهزة للاستلام.';
  var b=el('sa-daily-claim');b.disabled=claimed;b.textContent=claimed?'تم استلام مكافأة اليوم':'استلام مكافأة اليوم';
  b.onclick=function(){if(claimed||busy)return;busy=true;b.disabled=true;b.textContent='جارٍ الاستلام...';api('/api/economy/daily-reward','POST',{}).then(function(d2){state={playerId:d2.playerId,wallet:d2.wallet,inventory:d2.inventory};syncWalletTop();render(document.querySelector('#sa-economy-store [data-kind].active')?.dataset.kind||'weapon');toast('استلمت مكافأة اليوم '+d2.day+' بنجاح!');showDailyCalendar(false);}).catch(function(e){toast(e.message||'تعذر استلام المكافأة.');showDailyCalendar(false);}).finally(function(){busy=false;});};
 }).catch(function(){el('sa-daily-status').textContent='تعذر تحميل حالة المكافآت. تحقق من الاتصال.';});
}
function open(){
 modal();if(!state){toast('المتجر غير متصل حالياً.');return;}
 el('sa-economy-store').classList.add('open');render('weapon');showOffers();
 api('/api/store/offers').then(function(d){offers=d.offers||[];showOffers();}).catch(function(){});
 fetch(new URL('/api/ads/public?placement=store',window.SA_API_BASE||'https://strike-arena-server-hj8f.onrender.com').toString(),{cache:'no-store'}).then(function(r){return r.json();}).then(function(d){storeAds=d.ads||[];showOffers();}).catch(function(){});
}

function filterLocked(){
 if(typeof renderClasses==='function'&&!renderClasses.__saEconomyWrapped){var rc=renderClasses;var wrappedClasses=function(){rc();document.querySelectorAll('.weapon-card[data-id]').forEach(function(card){card.style.display=owned('weapon',card.dataset.id)?'':'none';});};wrappedClasses.__saEconomyWrapped=true;renderClasses=wrappedClasses;}
 if(typeof renderCharacters==='function'&&!renderCharacters.__saEconomyWrapped){var rch=renderCharacters;var wrappedChars=function(){rch();document.querySelectorAll('.char-card[data-id]').forEach(function(card){card.style.display=owned('character',card.dataset.id)?'':'none';});};wrappedChars.__saEconomyWrapped=true;renderCharacters=wrappedChars;}
}
function install(){
 styles();ensureWalletTop();modal();filterLocked();
 if(!document.__saEconomyVaultGuard){document.__saEconomyVaultGuard=true;document.addEventListener('click',function(ev){var b=ev.target&&ev.target.closest?ev.target.closest('.vault-item[data-kind][data-id]'):null;if(!b)return;var k=b.dataset.kind,id=b.dataset.id;if(['weapon','character','dance','outfit','armor','wskin'].includes(k)&&!owned(k,id)){ev.preventDefault();ev.stopImmediatePropagation();open();toast('هذا العنصر مقفل. يمكنك شراؤه من المتجر.');}},true);}
 var old=el('storeBtn');
 if(old){old.addEventListener('click',function(e){e.preventDefault();e.stopImmediatePropagation();open();},true);}
 else{
  var right=document.querySelector('.menu-top-right');
  if(right&&!el('sa-economy-open')){var b=document.createElement('button');b.id='sa-economy-open';b.type='button';b.textContent='🛒 المتجر';b.onclick=open;right.insertBefore(b,right.firstChild);}
 }
}
function init(){
 token=localStorage.getItem(TOKEN_KEY)||'';
 api('/api/economy/session','POST',{}).then(function(d){
  if(d.sessionToken){token=d.sessionToken;localStorage.setItem(TOKEN_KEY,token);}
  state={playerId:d.playerId,wallet:d.wallet,inventory:d.inventory};syncWalletTop();
  return api('/api/economy/catalog').then(function(c){catalog=c.items||[];});
 }).then(function(){
  if(typeof settings!=='undefined'){
   applyLoadout();
   try{persist();filterLocked();if(typeof renderClasses==='function')renderClasses();if(typeof renderCharacters==='function')renderCharacters();if(typeof syncCharButton==='function')syncCharButton();if(typeof updateMenu==='function')updateMenu();}catch(e){}
  }
  install();
  showDailyCalendar(true);
 }).catch(function(e){console.warn('[SA economy]',e);install();toast('قاعدة بيانات المتجر غير متصلة بعد.');});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
window.SAEconomy={open:open,getState:function(){return state;},isOwned:owned};
})();