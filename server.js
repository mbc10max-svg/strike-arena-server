'use strict';

const http = require('http');
const { WebSocketServer } = require('ws');
const economy = require('./economy-service');

const PORT = Number(process.env.PORT) || 3000;
const TICK_MS = 50; // 20 Hz world state sync
const MAX_PLAYERS = 10;

const rooms = new Map();

function genRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? genRoomCode() : code;
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch {}
  }
}

function broadcast(room, obj, excludeId = null) {
  const payload = JSON.stringify(obj);
  for (const p of room.players.values()) {
    if (p.id !== excludeId && p.ws && p.ws.readyState === 1) {
      try { p.ws.send(payload); } catch {}
    }
  }
}

function spawnPos(team, idx) {
  const z = team === 0 ? -24 : 24;
  const x = ((idx % 5) - 2) * 4;
  return { x, y: 0, z, yaw: team === 0 ? 0 : Math.PI };
}

function buildLobbyState(room) {
  return {
    t: 'lobby_state',
    roomCode: room.code,
    hostId: room.hostId,
    mapId: room.mapId,
    killLimit: room.killLimit,
    phase: room.phase,
    quickMatch: !!room.quickMatch,
    maxPlayers: MAX_PLAYERS,
    teamSize: room.teamSize || 5,
    playerCount: room.players.size,
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      ready: p.ready,
      isHost: p.id === room.hostId,
      connected: p.connected,
      classId: p.classId,
      characterId: p.characterId,
      peerId: p.peerId || null
    }))
  };
}

function buildWorldState(room) {
  return {
    t: 'world_state',
    teamScore: room.teamScore,
    timeLeft: Math.max(0, Math.ceil((room.matchEndsAt - Date.now()) / 1000)),
    killLimit: room.killLimit,
    players: [...Array.from(room.players.values()), ...Array.from((room.bots || new Map()).values())].map((p) => ({
      id: p.id, name: p.name, team: p.team, classId: p.classId || 'vanguard',
      characterId: p.characterId || 'kaen', slot: p.slot || 'primary',
      x: p.x, y: p.y, z: p.z, vx: p.vx || 0, vy: p.vy || 0, vz: p.vz || 0,
      yaw: p.yaw || 0, crouch: !!p.crouch, prone: !!p.prone, lean: p.lean || 0,
      onGround: p.onGround !== false,
      animState: p.animState || (Math.hypot(p.vx || 0, p.vz || 0) > 0.35 ? 'run' : 'idle'),
      hp: p.hp, maxHp: p.maxHp, shield: p.shield || 0, alive: !!p.alive,
      kills: p.kills || 0, deaths: p.deaths || 0, isBot: !!p.isBot,
      damageDealt: p.damageDealt || 0, damageTaken: p.damageTaken || 0
    }))
  };
}

function cancelQuickMatchCountdown(room) {
  if (room.quickCountdownTimer) { clearInterval(room.quickCountdownTimer); room.quickCountdownTimer = null; }
}
function cancelStartCountdown(room) {
  if (room && room.startCountdownTimer) {
    clearInterval(room.startCountdownTimer);
    room.startCountdownTimer = null;
  }
}
function makeBot(room, index, team) {
  const sp=spawnPos(team,index);
  return {id:'bot_'+room.code+'_'+(index+1),name:['RAVEN','GHOST','VIPER','NOVA','TITAN','ZERO','FALCON','ECHO','BLAZE','ONYX'][index%10],
    isBot:true,team,classId:'vanguard',characterId:'kaen',slot:'primary',x:sp.x,y:0,z:sp.z,vx:0,vy:0,vz:0,yaw:sp.yaw,
    hp:150,maxHp:150,shield:25,alive:true,kills:0,deaths:0,damageDealt:0,damageTaken:0,fireCd:1.2+Math.random()*1.2,phase:Math.random()*Math.PI*2,respawnTimer:0};
}
function scheduleQuickMatchStart(room) {
  if(!room||!room.quickMatch||room.phase!=='lobby')return;
  const connected=Array.from(room.players.values()).filter(p=>p.connected).length;
  if(connected<1){cancelQuickMatchCountdown(room);return;}
  if(room.quickCountdownTimer)return;
  let seconds=20;
  broadcast(room,{t:'quick_match_wait',seconds,humans:connected,minHumans:1,maxPlayers:MAX_PLAYERS});
  room.quickCountdownTimer=setInterval(()=>{
    if(!rooms.has(room.code)||room.phase!=='lobby'){cancelQuickMatchCountdown(room);return;}
    const active=Array.from(room.players.values()).filter(p=>p.connected).length;
    if(active<1){cancelQuickMatchCountdown(room);broadcast(room,buildLobbyState(room));return;}
    if(active >= (room.teamSize || 5) * 2){cancelQuickMatchCountdown(room);startMatch(room);return;}
    seconds--;
    if(seconds>0){if(seconds%5===0||seconds<=5)broadcast(room,{t:'quick_match_wait',seconds,humans:active,minHumans:1,maxPlayers:MAX_PLAYERS});return;}
    cancelQuickMatchCountdown(room);startMatch(room);
  },1000);
}
function startMatch(room) {
  if(room.phase==='playing')return;
  cancelQuickMatchCountdown(room);
  cancelStartCountdown(room);room.phase='playing';room.teamScore=[0,0];room.matchEndsAt=Date.now()+5*60*1000;room.bots=new Map();
  let bi=0,ri=0;
  for(const p of room.players.values()){
    const sp=spawnPos(p.team,p.team===0?bi++:ri++);
    Object.assign(p,{x:sp.x,y:sp.y,z:sp.z,yaw:sp.yaw,vx:0,vy:0,vz:0,hp:p.maxHp,shield:25,alive:true,kills:0,deaths:0,damageDealt:0,damageTaken:0,lastMoveAt:Date.now(),movementGraceUntil:Date.now()+2500,lastShotAt:0,invalidMoves:0});
  }
  let index=0;
  while(room.players.size+room.bots.size<(room.teamSize||5)*2){
    const blue=Array.from(room.players.values()).filter(p=>p.team===0).length+Array.from(room.bots.values()).filter(p=>p.team===0).length;
    const red=room.players.size+room.bots.size-blue;
    const team=blue<=red?0:1;const bot=makeBot(room,index++,team);room.bots.set(bot.id,bot);
  }
  broadcast(room,{t:'match_start',roomCode:room.code,mapId:room.mapId,teamSize:room.teamSize||5,killLimit:room.killLimit,teamScore:room.teamScore,
    players:buildWorldState(room).players,botCount:room.bots.size,humanCount:room.players.size});
}
function damageCombatant(room,attacker,target,amount,meta={}) {
  if(room.phase!=='playing'||!target||!target.alive||attacker.team===target.team)return;
  const damage=Math.max(1,Math.min(80,Number(amount)||22));
  const available=Math.max(0,Number(target.hp)||0)+Math.max(0,Number(target.shield)||0);
  const appliedDamage=Math.min(damage,available);
  let remaining=damage;
  if((target.shield||0)>0){const absorbed=Math.min(target.shield,remaining);target.shield-=absorbed;remaining-=absorbed;}
  target.hp=Math.max(0,target.hp-remaining);
  attacker.damageDealt=(Number(attacker.damageDealt)||0)+appliedDamage;
  target.damageTaken=(Number(target.damageTaken)||0)+appliedDamage;
  broadcast(room,{t:'player_hit',shooterId:attacker.id,targetId:target.id,hp:target.hp,shield:target.shield||0,dmg:appliedDamage,headshot:!!meta.headshot,point:meta.point||null});
  if(target.hp>0)return;
  target.alive=false;target.deaths=(target.deaths||0)+1;attacker.kills=(attacker.kills||0)+1;room.teamScore[attacker.team]++;
  broadcast(room,{t:'player_killed',killerId:attacker.id,killerName:attacker.name,killerKills:attacker.kills,
    victimId:target.id,victimName:target.name,victimDeaths:target.deaths,headshot:!!meta.headshot,icon:'AR',weapon:meta.weapon||'AR',teamScore:room.teamScore});
  if(room.teamScore[attacker.team]>=room.killLimit){endMatch(room);return;}
  target.respawnTimer=4;
  if (!target.isBot) {
    const roomCode = room.code;
    setTimeout(() => {
      if (!rooms.has(roomCode) || room.phase !== 'playing' || !room.players.has(target.id) || target.alive) return;
      const teamCount = Array.from(room.players.values()).filter(p => p.team === target.team).length;
      const sp = spawnPos(target.team, Math.floor(Math.random() * Math.max(1, Math.min(5, teamCount))));
      Object.assign(target, { x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw, vx: 0, vy: 0, vz: 0,
        hp: target.maxHp || 150, shield: 25, alive: true, lastMoveAt: Date.now(), movementGraceUntil: Date.now() + 1800 });
      broadcast(room, { t: 'player_respawned', id: target.id, ...sp, hp: target.hp, shield: target.shield });
    }, 4000);
  }
}
function updateQuickBots(room,dt) {
  if(!room.bots||!room.bots.size||room.phase!=='playing')return;
  const humans=Array.from(room.players.values()).filter(p=>p.connected&&p.alive);
  const bots=Array.from(room.bots.values());
  const combatants=[...humans,...bots];
  for(const bot of bots){
    if(!bot.alive){
      bot.respawnTimer-=dt;
      if(bot.respawnTimer<=0){
        const sp=spawnPos(bot.team,Math.floor(Math.random()*5));
        Object.assign(bot,{x:sp.x,y:0,z:sp.z,yaw:sp.yaw,vx:0,vy:0,vz:0,hp:bot.maxHp,shield:25,alive:true,fireCd:1,phase:Math.random()*6.28,lastBotX:sp.x,lastBotZ:sp.z,stuckTime:0});
        broadcast(room,{t:'player_respawned',id:bot.id,...sp,hp:bot.hp,shield:bot.shield});
      }
      continue;
    }
    const targets=combatants.filter(p=>p!==bot&&p.alive&&p.team!==bot.team&&Number.isFinite(p.x)&&Number.isFinite(p.z));
    // Prefer nearby opponents, but switch toward weakened enemies when distances are similar.
    targets.sort((a,b)=>{
      const score=p=>Math.hypot(p.x-bot.x,p.z-bot.z)-Math.max(0,150-(Number(p.hp)||150))*.055;
      return score(a)-score(b);
    });
    const target=targets[0];
    bot.phase=(bot.phase||0)+dt*1.8;
    let nx=0,nz=0,dist=Infinity;
    if(target){
      const dx=target.x-bot.x,dz=target.z-bot.z;
      dist=Math.max(.001,Math.hypot(dx,dz));nx=dx/dist;nz=dz/dist;
      bot.yaw=Math.atan2(dx,dz);
    }else{
      nx=Math.sin(bot.phase*.37);nz=Math.cos(bot.phase*.37);
    }
    // Orbit at combat range, close distance when far away, and disengage when too close.
    const strafe=Math.sin(bot.phase+(bot.team?Math.PI:0))*.34;
    const forward=target?(dist>14?1:dist<5?-.48:0):.65;
    let mx=nx*forward-nz*strafe,mz=nz*forward+nx*strafe;
    // Steer away from arena boundaries before the position clamp can pin a bot in place.
    const edgeX=Math.max(0,(Math.abs(bot.x)-30)/12)*-Math.sign(bot.x);
    const edgeZ=Math.max(0,(Math.abs(bot.z)-30)/12)*-Math.sign(bot.z);
    mx+=edgeX*1.8;mz+=edgeZ*1.8;
    const ml=Math.hypot(mx,mz)||1;mx/=ml;mz/=ml;
    const speed=target&&dist>24?4.0:3.45;
    bot.vx=mx*speed;bot.vz=mz*speed;
    const oldX=bot.x,oldZ=bot.z;
    bot.x=Math.max(-41,Math.min(41,bot.x+bot.vx*dt));
    bot.z=Math.max(-41,Math.min(41,bot.z+bot.vz*dt));
    const moved=Math.hypot(bot.x-oldX,bot.z-oldZ);
    bot.stuckTime=moved<Math.max(.012,speed*dt*.12)?(bot.stuckTime||0)+dt:0;
    bot.lastBotX=bot.x;bot.lastBotZ=bot.z;
    if(bot.stuckTime>.65){
      // Break repetitive edge/zero-vector loops by choosing a clear inward direction.
      const inwardX=-Math.sign(bot.x),inwardZ=-Math.sign(bot.z);
      const il=Math.hypot(inwardX,inwardZ)||1;
      bot.vx=inwardX/il*speed;bot.vz=inwardZ/il*speed;
      bot.x=Math.max(-41,Math.min(41,bot.x+bot.vx*dt*2));
      bot.z=Math.max(-41,Math.min(41,bot.z+bot.vz*dt*2));
      bot.yaw=Math.atan2(bot.vx,bot.vz);bot.stuckTime=0;
    }
    bot.fireCd-=dt;
    if(target&&dist<42&&bot.fireCd<=0){
      bot.fireCd=.48+Math.random()*.32;
      const accuracy=Math.max(.28,.72-dist*.009);
      if(Math.random()<accuracy)damageCombatant(room,bot,target,15+Math.floor(Math.random()*9),{weapon:'AR'});
      broadcast(room,{t:'player_shoot',id:bot.id,classId:bot.classId,slot:'primary',origin:{x:bot.x,y:1.35,z:bot.z},dir:{x:nx,y:0,z:nz}});
    }
  }
}
function endMatch(room) {
  if (room.phase !== 'playing') return;
  const matchPlayers = [...room.players.values(), ...Array.from((room.bots || new Map()).values())]
    .map((p) => ({
      id: p.id, name: p.name, team: p.team, isBot: !!p.isBot,
      kills: Number(p.kills) || 0, deaths: Number(p.deaths) || 0,
      damageDealt: Math.round(Number(p.damageDealt) || 0),
      damageTaken: Math.round(Number(p.damageTaken) || 0), alive: !!p.alive
    }))
    .sort((a, b) => b.kills - a.kills || b.damageDealt - a.damageDealt || a.deaths - b.deaths);
  room.phase = 'lobby';
  cancelQuickMatchCountdown(room);
  cancelStartCountdown(room);
  for (const p of room.players.values()) p.ready = false;
  broadcast(room, { t: 'match_end', teamScore: room.teamScore, players: matchPlayers });
  room.bots = new Map();
  broadcast(room, buildLobbyState(room));
}

function removePlayer(room, playerId, disconnected = false) {
  const p = room.players.get(playerId);
  if (!p) return;
  // A lobby countdown belongs to the current lobby membership; cancel it if anyone leaves.
  cancelStartCountdown(room);
  // Keep quick-match players in the room during an active match so their
  // authenticated session can reconnect and resume. Lobby disconnects are
  // still removed immediately, freeing their matchmaking slot.
  if (disconnected) {
    p.connected = false;
    p.ws = null;
    broadcast(room, { t: 'player_disconnected', id: p.id, name: p.name });
    if (room.quickMatch) scheduleQuickMatchStart(room);
    broadcast(room, buildLobbyState(room));
    return;
  }
  room.players.delete(playerId);
  if (room.quickMatch) cancelQuickMatchCountdown(room);
  broadcast(room, { t: 'player_left', id: p.id, name: p.name });
  if (room.players.size === 0) {
    clearInterval(room.loop);
    cancelQuickMatchCountdown(room);
    cancelStartCountdown(room);
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === playerId) {
    room.hostId = room.players.keys().next().value;
  }
  broadcast(room, buildLobbyState(room));
  if (room.quickMatch) scheduleQuickMatchStart(room);
}

function getOrCreateRoom(code, hostPlayer, mapId = 'arena', killLimit = 25, quickMatch = false, teamSize = 5) {
  const room = {
    code,
    hostId: hostPlayer.id,
    quickMatch: !!quickMatch,
    teamSize: Math.max(1, Math.min(5, Math.floor(Number(teamSize) || 5))),
    quickCountdownTimer: null,
    startCountdownTimer: null,
    mapId,
    killLimit: Number(killLimit) || 25,
    phase: 'lobby',
    teamScore: [0, 0],
    matchEndsAt: 0,
    players: new Map(),
    bots: new Map(),
    loop: null
  };
  room.loop = setInterval(() => {
    if (room.phase !== 'playing') return;
    if (Date.now() >= room.matchEndsAt) { endMatch(room); return; }
    updateQuickBots(room, TICK_MS / 1000);
    broadcast(room, buildWorldState(room));
  }, TICK_MS);
  rooms.set(code, room);
  return room;
}

const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2'
};

const ROOT_DIR = __dirname;
const crypto = require('crypto');
const ADS_FILE = process.env.ADS_DATA_FILE || path.join(ROOT_DIR, 'ads-data.json');
const ADS_UPLOAD_DIR = process.env.ADS_UPLOAD_DIR || path.join(path.dirname(ADS_FILE), 'ads-uploads');
const MAX_AD_UPLOAD_BYTES = 8 * 1024 * 1024;
const ADMIN_PASSWORD = String(process.env.ADS_ADMIN_PASSWORD || '');
const adminSessions = new Map();
const adminLoginAttempts = new Map();
const ADMIN_LOGIN_WINDOW_MS = 60_000;
const ADMIN_LOGIN_MAX_FAILURES = 5;
function adminLoginAddress(req) { return String(req.socket && req.socket.remoteAddress || 'unknown'); }
function adminLoginRetryAfter(req) {
  const key = adminLoginAddress(req), now = Date.now();
  let entry = adminLoginAttempts.get(key);
  if (!entry || entry.resetAt <= now) { entry = { count: 0, resetAt: now + ADMIN_LOGIN_WINDOW_MS }; adminLoginAttempts.set(key, entry); }
  return entry.count >= ADMIN_LOGIN_MAX_FAILURES ? Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) : 0;
}
function recordAdminLoginFailure(req) {
  const key = adminLoginAddress(req), now = Date.now();
  let entry = adminLoginAttempts.get(key);
  if (!entry || entry.resetAt <= now) entry = { count: 0, resetAt: now + ADMIN_LOGIN_WINDOW_MS };
  entry.count++;
  adminLoginAttempts.set(key, entry);
  if (adminLoginAttempts.size > 1000) for (const [address, value] of adminLoginAttempts) if (value.resetAt <= now) adminLoginAttempts.delete(address);
}
function clearAdminLoginFailures(req) { adminLoginAttempts.delete(adminLoginAddress(req)); }
let adsState = { ads: [] };
try { if (fs.existsSync(ADS_FILE)) { const d=JSON.parse(fs.readFileSync(ADS_FILE,'utf8')); if(Array.isArray(d.ads)) adsState=d; } } catch(e) { console.error('Ads data read failed:',e.message); }
function saveAds(){const tmp=ADS_FILE+'.tmp';fs.writeFileSync(tmp,JSON.stringify(adsState,null,2),{mode:0o600});fs.renameSync(tmp,ADS_FILE);}
function reply(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
function bodyJson(req,maxBytes=65536){return new Promise((resolve,reject)=>{let b='',tooLarge=false;req.on('data',c=>{if(tooLarge)return;b+=c;if(b.length>maxBytes){tooLarge=true;b='';}});req.on('end',()=>{if(tooLarge){reject(Error('الطلب كبير جداً'));return;}try{resolve(b?JSON.parse(b):{});}catch(e){reject(Error('بيانات غير صحيحة'));}});req.on('error',reject);});}
function safeUrl(v){if(!v)return true;try{const u=new URL(v);return u.protocol==='https:'||u.protocol==='http:';}catch(e){return false;}}
function safeAdMediaUrl(v){return safeUrl(v)||/^\/uploads\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp|gif|mp4|webm)$/i.test(String(v||''));}
function isAllowedAdFileType(mime,buf){
 const checks={
  'image/jpeg':()=>buf.length>3&&buf[0]===0xff&&buf[1]===0xd8&&buf[2]===0xff,
  'image/png':()=>buf.length>=8&&buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
  'image/webp':()=>buf.length>=12&&buf.toString('ascii',0,4)==='RIFF'&&buf.toString('ascii',8,12)==='WEBP',
  'image/gif':()=>buf.length>=6&&/^GIF8[79]a$/.test(buf.toString('ascii',0,6)),
  'video/mp4':()=>buf.length>=12&&buf.toString('ascii',4,8)==='ftyp',
  'video/webm':()=>buf.length>=4&&buf.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))
 };
 return Object.prototype.hasOwnProperty.call(checks,mime)&&checks[mime]();
}
const AD_FILE_EXTENSIONS={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm'};
function publicAds(placement='menu'){const n=Date.now(),slot=placement==='online'?'online':(placement==='store'?'store':'menu');return adsState.ads.filter(a=>(a.placement==='online'?'online':(a.placement==='store'?'store':'menu'))===slot&&a.enabled&&(!a.startsAt||Date.parse(a.startsAt)<=n)&&(!a.endsAt||Date.parse(a.endsAt)>n)).map(a=>({id:a.id,title:a.title,body:a.body,mediaUrl:a.mediaUrl,mediaType:a.mediaType,linkUrl:a.linkUrl,buttonText:a.buttonText,placement:slot}));}
function adsApi(req,res,p){
 if(p.startsWith('/api/economy/') || p==='/api/store/offers') { economy.handle(req,res,p); return true; }
 if(p==='/api/ads/public'&&req.method==='GET'){const placement=new URL(req.url,'http://localhost').searchParams.get('placement')||'menu';reply(res,200,{ads:publicAds(placement)});return true;}
 if(p==='/api/admin/login'&&req.method==='POST'){if(!ADMIN_PASSWORD){reply(res,503,{error:'اضبط ADS_ADMIN_PASSWORD في إعدادات Render أولاً.'});return true;}const retryAfter=adminLoginRetryAfter(req);if(retryAfter){res.writeHead(429,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Retry-After':String(retryAfter)});res.end(JSON.stringify({error:'تم إيقاف محاولات الدخول مؤقتاً بسبب تكرار كلمة المرور الخاطئة.'}));return true;}bodyJson(req).then(d=>{const a=Buffer.from(String(d.password||'')),b=Buffer.from(ADMIN_PASSWORD);if(a.length!==b.length||!crypto.timingSafeEqual(a,b)){recordAdminLoginFailure(req);reply(res,401,{error:'كلمة المرور غير صحيحة.'});return;}clearAdminLoginFailures(req);const t=crypto.randomBytes(32).toString('hex');adminSessions.set(t,Date.now()+28800000);reply(res,200,{token:t});}).catch(e=>reply(res,400,{error:e.message}));return true;}
 if(p.startsWith('/api/admin/')){const t=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');const exp=adminSessions.get(t);if(!t||!exp||exp<Date.now()){adminSessions.delete(t);reply(res,401,{error:'انتهت الجلسة، سجّل الدخول مجدداً.'});return true;}
  if(p.startsWith('/api/admin/store/')) { economy.handle(req,res,p,{admin:true}); return true; }
  if(p==='/api/admin/upload'&&req.method==='POST'){
   bodyJson(req,Math.ceil(MAX_AD_UPLOAD_BYTES*1.5)+65536).then(d=>{
    const mime=String(d.mimeType||'').toLowerCase();
    const encoded=String(d.dataBase64||'');
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||encoded.length%4!==0){reply(res,400,{error:'ملف غير صالح.'});return;}
    const file=Buffer.from(encoded,'base64');
    if(!file.length||file.length>MAX_AD_UPLOAD_BYTES){reply(res,413,{error:'الحد الأقصى لحجم الملف 8 ميجابايت.'});return;}
    if(!isAllowedAdFileType(mime,file)){reply(res,415,{error:'نوع الملف غير مدعوم أو محتواه غير مطابق.'});return;}
    try{
     fs.mkdirSync(ADS_UPLOAD_DIR,{recursive:true});
     const filename=crypto.randomBytes(18).toString('hex')+'.'+AD_FILE_EXTENSIONS[mime];
     fs.writeFileSync(path.join(ADS_UPLOAD_DIR,filename),file,{mode:0o644,flag:'wx'});
     reply(res,201,{ok:true,mediaUrl:'/uploads/'+filename,mediaType:mime.startsWith('video/')?'video':'image',size:file.length});
    }catch(e){reply(res,500,{error:'تعذر حفظ ملف الإعلان. تحقق من مساحة التخزين وإعدادات القرص.'});}
   }).catch(e=>reply(res,400,{error:e.message}));
   return true;
  }
  if(p==='/api/admin/ads'&&req.method==='GET'){reply(res,200,adsState);return true;}
  if(p==='/api/admin/ads'&&req.method==='PUT'){bodyJson(req).then(d=>{if(!Array.isArray(d.ads)||d.ads.length>30){reply(res,400,{error:'قائمة الإعلانات غير صحيحة (الحد 30).'});return;}const out=[];for(const x of d.ads){const a={id:String(x.id||crypto.randomUUID()).slice(0,64),title:String(x.title||'').trim().slice(0,100),body:String(x.body||'').trim().slice(0,240),mediaUrl:String(x.mediaUrl||'').trim().slice(0,2000),mediaType:x.mediaType==='video'?'video':'image',placement:x.placement==='online'?'online':(x.placement==='store'?'store':'menu'),linkUrl:String(x.linkUrl||'').trim().slice(0,2000),buttonText:String(x.buttonText||'اعرف المزيد').slice(0,40),startsAt:x.startsAt?String(x.startsAt).slice(0,40):'',endsAt:x.endsAt?String(x.endsAt).slice(0,40):'',durationDays:Math.max(0,Math.min(3650,Math.floor(Number(x.durationDays)||0))),durationHours:Math.max(0,Math.min(23,Math.floor(Number(x.durationHours)||0))),enabled:!!x.enabled};if(!a.title||!safeAdMediaUrl(a.mediaUrl)||!safeUrl(a.linkUrl)){reply(res,400,{error:'العنوان مطلوب وروابط الإعلان يجب أن تكون HTTP أو HTTPS أو ملفاً مرفوعاً.'});return;}if((a.startsAt&&!Number.isFinite(Date.parse(a.startsAt)))||(a.endsAt&&!Number.isFinite(Date.parse(a.endsAt)))||(a.startsAt&&a.endsAt&&Date.parse(a.endsAt)<=Date.parse(a.startsAt))){reply(res,400,{error:'تحقق من تاريخ بداية ونهاية الإعلان.'});return;}out.push(a);}adsState={ads:out,updatedAt:new Date().toISOString()};try{saveAds();reply(res,200,{ok:true,count:out.length});}catch(e){reply(res,500,{error:'فشل حفظ الإعلانات: '+e.message});}}).catch(e=>reply(res,400,{error:e.message}));return true;}
  if(p==='/api/admin/logout'&&req.method==='POST'){adminSessions.delete(t);reply(res,200,{ok:true});return true;}reply(res,404,{error:'المسار غير موجود'});return true;}
 return false;
}
const server = http.createServer((req, res) => {
  // Public game API is hosted separately from HTML5 portals such as itch.io.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  let reqPath;
  try {
    reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  if (adsApi(req, res, reqPath)) return;
  if (reqPath === '/health' || reqPath === '/status') {
    const playerCount = Array.from(rooms.values()).reduce((n, room) => n + room.players.size, 0);
    const roomCount = rooms.size;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true, service: 'STRIKE ARENA', rooms: roomCount, players: playerCount, maxPlayersPerRoom: MAX_PLAYERS, matchmaking: 'active', databaseConfigured: !!process.env.DATABASE_URL, adminPanelConfigured: !!ADMIN_PASSWORD }));
    return;
  }

  if (reqPath.startsWith('/uploads/')) {
    const filename = reqPath.slice('/uploads/'.length);
    if (!/^[A-Za-z0-9_-]+\.(?:jpe?g|png|webp|gif|mp4|webm)$/i.test(filename)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not Found'); return;
    }
    const uploadedPath = path.join(ADS_UPLOAD_DIR, filename);
    fs.stat(uploadedPath, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not Found'); return; }
      const ext = path.extname(filename).toLowerCase();
      const uploadMime = {'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.webm':'video/webm'};
      res.writeHead(200, { 'Content-Type': uploadMime[ext] || 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options':'nosniff' });
      fs.createReadStream(uploadedPath).pipe(res);
    });
    return;
  }

  let relPath = reqPath === '/mobile' ? 'strike_arena-mobile.html' : (reqPath === '/pc' ? 'index.html' : (reqPath === '/' ? (fs.existsSync(path.join(ROOT_DIR, 'index.html')) ? 'index.html' : 'strike_arena-pc.html') : reqPath.replace(/^\/+/, '')));
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.resolve(ROOT_DIR, safePath);
  const relativePath = path.relative(ROOT_DIR, fullPath);

  if (relativePath === '..' || relativePath.startsWith('..' + path.sep) || path.isAbsolute(relativePath) || safePath === 'server.js' || safePath === 'package.json' || safePath === 'render.yaml') {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    });
    fs.createReadStream(fullPath).pipe(res);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 64 * 1024, perMessageDeflate: false });

wss.on('connection', (ws) => {
  let currentRoom = null;
  let currentPlayerId = null;
  // Allow normal 20 Hz movement plus combat traffic, while limiting message floods.
  let messageWindowStartedAt = Date.now();
  let messageWindowCount = 0;

  ws.on('message', (raw, isBinary) => {
    if (isBinary) {
      try { ws.close(1003, 'Text messages only'); } catch {}
      return;
    }
    const now = Date.now();
    if (now - messageWindowStartedAt >= 10000) {
      messageWindowStartedAt = now;
      messageWindowCount = 0;
    }
    messageWindowCount++;
    if (messageWindowCount > 600) {
      try { ws.close(1008, 'Message rate exceeded'); } catch {}
      return;
    }
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || !msg.t) return;

    if (msg.t === 'ping') {
      send(ws, { t: 'pong', ts: msg.ts });
      return;
    }

    if (msg.t === 'create_room' || msg.t === 'join_room' || msg.t === 'quick_match') {
      const pid = String(msg.playerId || 'p_' + Math.random().toString(36).slice(2, 10));
      const suppliedToken = String(msg.sessionToken || '');
      const name = String(msg.name || 'PLAYER').slice(0, 20);
      const classId = String(msg.classId || 'vanguard');
      const characterId = String(msg.characterId || 'kaen');

      let room = null;
      let reconnected = false;
      let isQuick = msg.t === 'quick_match';

      if (msg.t === 'create_room') {
        const code = genRoomCode();
        room = getOrCreateRoom(code, { id: pid }, msg.mapId || 'arena', msg.killLimit || 25, false, msg.teamSize || 5);
      } else if (msg.t === 'join_room') {
        const code = String(msg.roomCode || '').trim().toUpperCase();
        room = rooms.get(code);
        if (!room) {
          send(ws, { t: 'error', code: 'ROOM_NOT_FOUND', message: 'الغرفة غير موجودة' });
          return;
        }
      } else {
        for (const r of rooms.values()) {
          if (r.quickMatch && r.players.size < (r.teamSize || 5) * 2 && r.phase === 'lobby') { room = r; break; }
        }
        if (!room) room = getOrCreateRoom(genRoomCode(), { id: pid }, 'arena', 25, true, 5);
      }

      if (room.players.has(pid)) {
        const existing = room.players.get(pid);
        // Player IDs are visible in lobby snapshots; require the private session token to prevent account takeover.
        if (!suppliedToken || suppliedToken !== existing.token) {
          send(ws, { t: 'error', code: 'SESSION_INVALID', message: 'بيانات الجلسة غير صالحة. أعد فتح اللعبة وحاول الدخول مجدداً.' });
          return;
        }
        // Retire the previous socket before binding the new authenticated session.
        if (existing.ws && existing.ws !== ws && existing.ws.readyState === 1) {
          try { existing.ws.close(4001, 'Session reconnected'); } catch {}
        }
        existing.ws = ws;
        existing.connected = true;
        // Give the resumed client a short reconciliation window for its restored position.
        existing.lastMoveAt = Date.now();
        existing.movementGraceUntil = Date.now() + 2500;
        existing.invalidMoves = 0;
        reconnected = true;
        currentRoom = room;
        currentPlayerId = pid;
        send(ws, { t: 'room_joined', roomCode: room.code, playerId: pid, sessionToken: existing.token, team: existing.team, isHost: room.hostId === pid, reconnected: true, quickMatch: room.quickMatch });
        broadcast(room, { t: 'player_reconnected', id: pid, name: existing.name }, pid);
        broadcast(room, buildLobbyState(room));
        if (room.phase === 'playing') {
          send(ws, { t: 'match_start', roomCode: room.code, mapId: room.mapId, teamSize: room.teamSize || 5, killLimit: room.killLimit,
            teamScore: room.teamScore, players: buildWorldState(room).players, botCount: room.bots.size,
            humanCount: room.players.size, resume: true });
        } else if (room.quickMatch) {
          scheduleQuickMatchStart(room);
        }
        return;
      }

      if (room.phase !== 'lobby') {
        send(ws, { t: 'error', code: 'MATCH_IN_PROGRESS', message: 'المباراة بدأت بالفعل. انتظر نهايتها أو انضم إلى غرفة أخرى.' });
        return;
      }
      if (room.players.size >= (room.teamSize || 5) * 2) {
        send(ws, { t: 'error', code: 'ROOM_FULL', message: 'الغرفة ممتلئة' });
        return;
      }

      const blueCount = Array.from(room.players.values()).filter((p) => p.team === 0).length;
      const redCount = room.players.size - blueCount;
      const team = blueCount <= redCount ? 0 : 1;
      const sp = spawnPos(team, team === 0 ? blueCount : redCount);

      // Issue an unpredictable session secret on the server; never trust a client-chosen token.
      const token = crypto.randomBytes(32).toString('hex');
      const player = {
        id: pid, token, name, classId, characterId, team, ready: false, connected: true, ws,
        slot: 'primary', x: sp.x, y: sp.y, z: sp.z, vx: 0, vy: 0, vz: 0, yaw: sp.yaw,
        crouch: false, prone: false, lean: 0, onGround: true, animState: 'idle',
        hp: 150, maxHp: 150, shield: 25, alive: true,
        kills: 0, deaths: 0, peerId: msg.peerId || null,
        lastMoveAt: Date.now(), movementGraceUntil: Date.now() + 2500, lastShotAt: 0, invalidMoves: 0
      };

      room.players.set(pid, player);
      currentRoom = room;
      currentPlayerId = pid;

      send(ws, { t: 'room_joined', roomCode: room.code, playerId: pid, sessionToken: token, team, isHost: room.hostId === pid, reconnected, quickMatch: isQuick });
      broadcast(room, buildLobbyState(room));
      if (isQuick) scheduleQuickMatchStart(room);
      return;
    }

    if (!currentRoom || !currentPlayerId) return;
    const me = currentRoom.players.get(currentPlayerId);
    // A replaced/stale socket must never control the player's current session.
    if (!me || me.ws !== ws) return;

    if (msg.t === 'leave_room') {
      removePlayer(currentRoom, currentPlayerId, false);
      currentRoom = null;
      currentPlayerId = null;
      return;
    }

    if (msg.t === 'switch_team') {
      if (currentRoom.phase !== 'lobby') return;
      const nextTeam = me.team === 0 ? 1 : 0;
      const nextCount = Array.from(currentRoom.players.values()).filter(p => p.team === nextTeam).length;
      const currentCount = Array.from(currentRoom.players.values()).filter(p => p.team === me.team).length;
      if (nextCount >= currentCount) {
        send(ws, { t: 'error', code: 'TEAM_UNBALANCED', message: 'لا يمكن نقل اللاعب لأن الفريق الآخر سيصبح أكبر.' });
        return;
      }
      me.team = nextTeam;
      broadcast(currentRoom, buildLobbyState(currentRoom));
      return;
    }

    if (msg.t === 'set_ready') {
      if (currentRoom.phase !== 'lobby') return;
      me.ready = !!msg.ready;
      broadcast(currentRoom, buildLobbyState(currentRoom));
      return;
    }

    if (msg.t === 'update_room_settings' && currentRoom.hostId === me.id) {
      if (currentRoom.phase !== 'lobby') return;
      if (typeof msg.mapId === 'string' && /^[a-z0-9_-]{1,32}$/i.test(msg.mapId)) currentRoom.mapId = msg.mapId;
      if (Number.isFinite(Number(msg.killLimit))) currentRoom.killLimit = Math.max(1, Math.min(100, Math.floor(Number(msg.killLimit))));
      if (Number.isFinite(Number(msg.teamSize))) currentRoom.teamSize = Math.max(1, Math.min(5, Math.floor(Number(msg.teamSize))));
      broadcast(currentRoom, buildLobbyState(currentRoom));
      return;
    }

    if (msg.t === 'start_match' && currentRoom.hostId === me.id) {
      if (typeof msg.mapId === 'string' && /^[a-z0-9_-]{1,32}$/i.test(msg.mapId)) currentRoom.mapId = msg.mapId;
      if (Number.isFinite(Number(msg.killLimit))) currentRoom.killLimit = Math.max(1, Math.min(100, Math.floor(Number(msg.killLimit))));
      if (Number.isFinite(Number(msg.teamSize))) currentRoom.teamSize = Math.max(1, Math.min(5, Math.floor(Number(msg.teamSize))));
      const roomToStart = currentRoom;
      if (roomToStart.phase !== 'lobby' || roomToStart.startCountdownTimer) return;
      let sec = 3;
      roomToStart.startCountdownTimer = setInterval(() => {
        if (!rooms.has(roomToStart.code) || roomToStart.phase !== 'lobby' || !roomToStart.players.has(me.id) || !roomToStart.players.get(me.id).connected) {
          cancelStartCountdown(roomToStart);
          return;
        }
        if (sec > 0) {
          broadcast(roomToStart, { t: 'lobby_countdown', seconds: sec-- });
        } else {
          cancelStartCountdown(roomToStart);
          startMatch(roomToStart);
        }
      }, 1000);
      return;
    }

    if (msg.t === 'move') {
      if (currentRoom.phase !== 'playing' || !me.alive) return;
      const nx = Number(msg.x), ny = Number(msg.y), nz = Number(msg.z);
      const nvx = Number(msg.vx), nvy = Number(msg.vy), nvz = Number(msg.vz);
      const nyaw = Number(msg.yaw), nlean = Number(msg.lean);
      if (![nx, ny, nz, nvx, nvy, nvz, nyaw].every(Number.isFinite)) return;
      if (Math.abs(nx) > 300 || Math.abs(nz) > 300 || ny < -8 || ny > 60 ||
          Math.abs(nvx) > 24 || Math.abs(nvy) > 35 || Math.abs(nvz) > 24) {
        me.invalidMoves = (me.invalidMoves || 0) + 1;
        if (me.invalidMoves >= 8) { try { ws.close(1008, 'Invalid movement'); } catch {} }
        return;
      }
      const now = Date.now();
      const elapsed = Math.max(0.05, Math.min(0.5, (now - (me.lastMoveAt || now)) / 1000));
      const horizontalStep = Math.hypot(nx - me.x, nz - me.z);
      const verticalStep = Math.abs(ny - me.y);
      if (now > (me.movementGraceUntil || 0) && (horizontalStep > 3 + elapsed * 18 || verticalStep > 2.5 + elapsed * 16)) {
        me.invalidMoves = (me.invalidMoves || 0) + 1;
        if (me.invalidMoves >= 12) { try { ws.close(1008, 'Movement limit exceeded'); } catch {} }
        return;
      }
      me.invalidMoves = Math.max(0, (me.invalidMoves || 0) - 1);
      me.lastMoveAt = now;
      me.x = nx; me.y = ny; me.z = nz;
      me.vx = nvx; me.vy = nvy; me.vz = nvz;
      me.yaw = Math.atan2(Math.sin(nyaw), Math.cos(nyaw));
      me.crouch = !!msg.crouch;
      me.prone = !!msg.prone;
      me.lean = Number.isFinite(nlean) ? Math.max(-1, Math.min(1, nlean)) : 0;
      me.onGround = msg.onGround !== false && msg.onGround !== 0;
      const anim = String(msg.animState || 'idle').slice(0, 48);
      me.animState = /^(idle|run|jump|crouch|dead|dance(?::[a-z0-9_-]{1,32})?)$/i.test(anim) ? anim : 'idle';
      return;
    }

    if (msg.t === 'shoot') {
      // Combat is accepted only during an active match.
      if (currentRoom.phase !== 'playing' || !me.alive) return;

      const slot = ['primary', 'pistol', 'knife'].includes(String(msg.slot)) ? String(msg.slot) : 'primary';
      const now = Date.now();
      const minShotGap = slot === 'knife' ? 300 : (slot === 'pistol' ? 130 : 55);
      if (me.lastShotAt && now - me.lastShotAt < minShotGap) return;
      me.lastShotAt = now;

      const finitePoint = (v) => v && Number.isFinite(Number(v.x)) && Number.isFinite(Number(v.y)) && Number.isFinite(Number(v.z));
      const origin = msg.origin;
      const dir = msg.dir;
      if (!finitePoint(origin) || !finitePoint(dir)) return;
      const ox = Number(origin.x), oy = Number(origin.y), oz = Number(origin.z);
      const dx = Number(dir.x), dy = Number(dir.y), dz = Number(dir.z);
      const dirLength = Math.hypot(dx, dy, dz);
      if (dirLength < 0.85 || dirLength > 1.15) return;
      // Reject shots whose claimed origin is far from the shooter's latest server-known position.
      if (Math.hypot(ox - me.x, oz - me.z) > 4 || Math.abs(oy - (me.y + 1.35)) > 4) return;

      broadcast(currentRoom, {
        t: 'player_shoot', id: me.id, slot,
        origin: { x: ox, y: oy, z: oz },
        dir: { x: dx / dirLength, y: dy / dirLength, z: dz / dirLength }
      }, me.id);

      const targets = [...currentRoom.players.values(), ...Array.from((currentRoom.bots || new Map()).values())];
      const hits = Array.isArray(msg.hits) ? msg.hits.slice(0, 8) : [];
      let totalDamage = 0;
      for (const hit of hits) {
        if (totalDamage >= 80 || !hit || typeof hit !== 'object') break;
        const target = targets.find(p => p.id === String(hit.targetId || ''));
        if (!target || !target.alive || target.team === me.team) continue;
        const tx = Number(target.x), ty = Number(target.y), tz = Number(target.z);
        if (![tx, ty, tz].every(Number.isFinite)) continue;
        const targetDistance = Math.hypot(tx - ox, tz - oz);
        const maxRange = slot === 'knife' ? 3.2 : 120;
        if (targetDistance > maxRange) continue;

        // A reported impact must be close to the target's current server-known position.
        const point = finitePoint(hit.point) ? {
          x: Number(hit.point.x), y: Number(hit.point.y), z: Number(hit.point.z)
        } : null;
        if (!point || Math.hypot(point.x - tx, point.z - tz) > 2.5 || Math.abs(point.y - (ty + 1.1)) > 2.8) continue;

        const headshot = hit.part === 'head';
        // Ignore client-supplied damage values; calculate conservative damage on the server.
        const baseDamage = slot === 'knife' ? 58 : (slot === 'pistol' ? (headshot ? 48 : 24) : (headshot ? 44 : 22));
        const damage = Math.min(baseDamage, 80 - totalDamage);
        totalDamage += damage;
        damageCombatant(currentRoom, me, target, damage, {
          headshot, point, weapon: slot === 'knife' ? 'COMBAT KNIFE' : (slot === 'pistol' ? 'PISTOL-9' : 'AR')
        });
        if (currentRoom.phase !== 'playing') break;
      }
      return;
    }

    if (msg.t === 'reload') {
      broadcast(currentRoom, { t: 'player_reload', id: me.id }, me.id);
      return;
    }

    if (msg.t === 'weapon_select') {
      me.slot = msg.slot || 'primary';
      if (msg.classId) me.classId = msg.classId;
      broadcast(currentRoom, { t: 'player_weapon', id: me.id, slot: me.slot, classId: me.classId }, me.id);
      return;
    }

    if (msg.t === 'grenade_boom') {
      broadcast(currentRoom, { t: 'boom', id: me.id, x: msg.x, y: msg.y, z: msg.z }, me.id);
      return;
    }

    if (msg.t === 'chat') {
      broadcast(currentRoom, { ...msg, id: me.id, name: me.name, team: me.team });
    }
  });

  ws.on('close', () => {
    if (!currentRoom || !currentPlayerId) return;
    const player = currentRoom.players.get(currentPlayerId);
    // Ignore close events from sockets that were replaced during reconnection.
    if (player && player.ws === ws) {
      removePlayer(currentRoom, currentPlayerId, currentRoom.phase === 'playing');
    }
  });
});

server.listen(PORT, () => {
  console.log(`STRIKE ARENA server listening on port ${PORT}`);
});
