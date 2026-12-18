/* Shared STRIKE ARENA store client. */
(function(){
'use strict';
var TOKEN_KEY='sa_economy_session_v1',token='',state=null,catalog=[],offers=[],storeAds=[],busy=false;
function el(id){return document.getElementById(id);}
function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function api(path,method,body){return fetch(path,{method:method||'GET',headers:Object.assign({'Content-Type':'application/json'},token?{Authorization:'Bearer '+token}:{}),body:body?JSON.stringify(body):undefined}).then(function(r){return r.json().catch(function(){return {};}).then(function(d){if(!r.ok)throw new Error(d.error||'تعذر الاتصال بالخادم');return d;});});}
function owned(kind,id){return !!(state&&state.inventory.indexOf(kind+':'+id)>=0);}
function applyLoadout(){if(typeof settings==='undefined'||!state)return;if(!owned('weapon',settings.classId))settings.classId='vanguard';if(!owned('character',settings.characterId))settings.characterId='kaen';if(!owned('dance',settings.danceId))settings.danceId='moonwalk';if(!owned('outfit',settings.outfitId))settings.outfitId='shadow';if(!owned('armor',settings.armorSkinId))settings.armorSkinId='light';if(!owned('wskin',settings.weaponSkinId))settings.weaponSkinId='obsidian';}
function ensureWalletTop(){
 var host=document.querySelector('.menu-top-right');if(!host)return null;
 var chip=el('sa-e-top-wallet');
 if(!chip){
  chip=document.createElement('div');chip.id='sa-e-top-wallet';chip.setAttribute('aria-label','رصيد الذهب والماس');
  chip.innerHTML='<span class="sa-wallet-currency"><i>🪙</i><b id="sa-top-gold">—</b></span><span class="sa-wallet-currency"><i>💎</i><b id="sa-top-diamonds">—</b></span>';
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
 document.head.appendChild(s);
}
function modal(){
 if(el('sa-economy-store'))return;
 var e=document.createElement('section');e.id='sa-economy-store';e.innerHTML='<div class="head"><div><small style="color:#6acdf4;font-weight:900">STRIKE ARENA / STORE</small><h2>المتجر</h2></div><div id="sa-e-wallet" class="wallet"></div><div><button id="sa-e-daily" class="primary">المكافأة اليومية</button> <button id="sa-e-close" class="close">إغلاق ✕</button></div></div><div class="body"><div id="sa-e-offers" class="offers"></div><div class="tabs"><button data-kind="weapon" class="active">الأسلحة</button><button data-kind="character">الشخصيات</button><button data-kind="dance">الرقصات</button><button data-kind="outfit">الأزياء</button><button data-kind="armor">الدروع</button><button data-kind="wskin">طلاء الأسلحة</button></div><div id="sa-e-grid" class="grid"></div><p class="note">المشتريات محفوظة على الخادم لهذا اللاعب وهذا الجهاز.</p></div>';
 document.body.appendChild(e);
 el('sa-e-close').onclick=function(){e.classList.remove('open');};
 el('sa-e-daily').onclick=function(){daily(false);};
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
  return '<article class="item"><h3>'+esc(x.name)+'</h3><p>'+(kind==='weapon'?'سلاح قتالي':kind==='character'?'شخصية قتالية':'رقصة')+'</p><div class="price">'+(yes?'مملوك ✓':price)+'</div><button data-kind="'+esc(kind)+'" data-id="'+esc(x.id)+'" '+(selected?'disabled':'')+'>'+action+'</button></article>';
 }).join('')||'<p>لا توجد عناصر.</p>';
 el('sa-e-wallet').innerHTML=wallet();syncWalletTop();
 Array.prototype.forEach.call(root.querySelectorAll('button[data-id]'),function(b){b.onclick=function(){choose(b.dataset.kind,b.dataset.id);};});
}
function showOffers(){
 var root=el('sa-e-offers');if(!root)return;
 root.innerHTML=offers.map(function(o){return '<div class="offer"><b>'+esc(o.title)+'</b><p>'+esc(o.description||'عرض محدود')+'</p><small>'+(o.currency==='diamond'?'💎':'🪙')+' '+Number(o.price).toLocaleString()+'</small><p><button data-offer-kind="'+esc(o.itemkind)+'" data-offer-id="'+esc(o.itemid)+'">شراء العرض</button></p></div>';}).join('');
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
function daily(autoClaim){
 if(busy||!state)return;busy=true;
 api('/api/economy/daily-reward','POST',{}).then(function(d){state={playerId:d.playerId,wallet:d.wallet,inventory:d.inventory};syncWalletTop();render(document.querySelector('#sa-economy-store [data-kind].active')?.dataset.kind||'weapon');toast('مكافأة الدخول: +120 ذهب و+3 ماسات.');}).catch(function(e){if(String(e.message||'').indexOf('استلمت المكافأة اليومية بالفعل')>=0){if(!autoClaim)toast('استلمت مكافأة اليوم بالفعل. عد غداً.');return;}if(!autoClaim)toast(e.message);else console.warn('[SA daily reward]',e.message);}).finally(function(){busy=false;});
}
function open(){
 modal();if(!state){toast('المتجر غير متصل حالياً.');return;}
 el('sa-economy-store').classList.add('open');render('weapon');showOffers();
 api('/api/store/offers').then(function(d){offers=d.offers||[];showOffers();}).catch(function(){});
 fetch('/api/ads/public?placement=store',{cache:'no-store'}).then(function(r){return r.json();}).then(function(d){storeAds=d.ads||[];showOffers();}).catch(function(){});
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
  daily(true);
 }).catch(function(e){console.warn('[SA economy]',e);install();toast('قاعدة بيانات المتجر غير متصلة بعد.');});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
window.SAEconomy={open:open,getState:function(){return state;},isOwned:owned};
})();