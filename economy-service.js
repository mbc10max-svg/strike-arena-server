'use strict';
const crypto = require('crypto');
const { Pool } = require('pg');

const pool = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
  max: 5, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000
}) : null;
let schemaReady = null;

const CATALOG = {
 weapon: {
  vanguard:{name:'Vanguard',price:0,currency:'gold'},phantom:{name:'Phantom',price:1200,currency:'gold'},viper:{name:'Viper',price:900,currency:'gold'},breacher:{name:'Breacher',price:1000,currency:'gold'},specter:{name:'Specter',price:1400,currency:'gold'},titan:{name:'Titan',price:1600,currency:'gold'},ronin:{name:'Ronin',price:1100,currency:'gold'},blazer:{name:'Blazer',price:1300,currency:'gold'},havoc:{name:'Havoc',price:1500,currency:'gold'},deadeye:{name:'Deadeye',price:18,currency:'diamond'},warden:{name:'Warden',price:1400,currency:'gold'},maul:{name:'Maul',price:1600,currency:'gold'},lance:{name:'Lance',price:1700,currency:'gold'},crossbow:{name:'Crossbow',price:1200,currency:'gold'},pyro:{name:'Pyro',price:1500,currency:'gold'},rocket:{name:'Rocket',price:19,currency:'diamond'},lever:{name:'Lever',price:1300,currency:'gold'},minigun:{name:'Minigun',price:22,currency:'diamond'},arcweaver:{name:'Arcweaver',price:20,currency:'diamond'},snare:{name:'Snare',price:1400,currency:'gold'},hammer:{name:'Hammer',price:1700,currency:'gold'}
 },
 character: {
  kaen:{name:'Kaen',price:0,currency:'gold'},sable:{name:'Sable',price:1800,currency:'gold'},bruno:{name:'Bruno',price:1800,currency:'gold'},vostok:{name:'Vostok',price:2000,currency:'gold'},raad:{name:'Raad',price:2000,currency:'gold'},mira:{name:'Mira',price:2200,currency:'gold'},nasser:{name:'Nasser',price:2200,currency:'gold'},layla:{name:'Layla',price:2600,currency:'gold'},karim:{name:'Karim',price:30,currency:'diamond'}
 },
 dance: {
  moonwalk:{name:'الانزلاق القمري',price:0,currency:'gold'},chill:{name:'إيقاع OVO الهادئ',price:0,currency:'gold'},
  cyber:{name:'روبوت سايبر بوب',price:15,currency:'diamond'},dab:{name:'نبض الجزيرة وDab',price:1400,currency:'gold'},dragon:{name:'هزة الدريل والتنين',price:900,currency:'gold'},tornado:{name:'إعصار البوب الخاطف',price:18,currency:'diamond'},victory:{name:'نشيد النصر الملكي',price:1400,currency:'gold'},salute:{name:'تحية القائد العسكرية',price:900,currency:'gold'},eminem:{name:'إيقاع إمينيم السريع',price:18,currency:'diamond'},weeknd:{name:'أضواء ذا ويكند',price:18,currency:'diamond'},brunomars:{name:'فانك برونو مارس',price:1400,currency:'gold'},bts:{name:'تناغم BTS الديناميكي',price:18,currency:'diamond'},shakira:{name:'إيقاع شاكيرا اللاتيني',price:1400,currency:'gold'},bieber:{name:'بوب جاستن بيبر',price:900,currency:'gold'},dualipa:{name:'ديسكو دوا ليبا',price:1400,currency:'gold'},billie:{name:'أسلوب بيلي إيليش',price:900,currency:'gold'},postmalone:{name:'نغمة بوست مالون',price:900,currency:'gold'},kendrick:{name:'فلو كيندريك لامار',price:1400,currency:'gold'},snoop:{name:'كلاسيك سنوب دوغ',price:18,currency:'diamond'},usher:{name:'انزلاق أشر السلس',price:1400,currency:'gold'},beyonce:{name:'استعراض بيونسيه',price:18,currency:'diamond'},taylor:{name:'تألق تايلور سويفت',price:900,currency:'gold'},badbunny:{name:'ريغيتون باد باني',price:1400,currency:'gold'},jbalvin:{name:'فيستا جيه بالفين',price:900,currency:'gold'},imaginedragons:{name:'طاقة إماجن دراغونز',price:1400,currency:'gold'},marshmello:{name:'حفلة مارشميلو',price:18,currency:'diamond'},alanwalker:{name:'نبض آلان ووكر',price:900,currency:'gold'},guetta:{name:'ريمكس ديفيد غيتا',price:1400,currency:'gold'}
 },
 outfit: {
  shadow:{name:'بدلة الظل الليلية',price:450,currency:'gold'},desert:{name:'عاصفة الصحراء',price:450,currency:'gold'},cyber:{name:'نيون سايبر 2099',price:800,currency:'gold'},crimson:{name:'التنين القرمزي',price:1150,currency:'gold'},emerald:{name:'سم الأفعى',price:800,currency:'gold'},arctic:{name:'الصقيع القطبي',price:450,currency:'gold'},gold:{name:'بدلة الفرعون الملكية',price:15,currency:'diamond'},plasma:{name:'عاصفة البلازما',price:1150,currency:'gold'},inferno:{name:'الجحيم البركاني',price:15,currency:'diamond'},forest:{name:'شبح الغابة',price:450,currency:'gold'}
 },
 armor: {
  light:{name:'درع كربون خفيف',price:0,currency:'gold'},tactical:{name:'درع فولاذ تكتيكي',price:350,currency:'gold'},heavy:{name:'درع تيتانيوم ثقيل',price:650,currency:'gold'},neon:{name:'درع طاقة نيون',price:950,currency:'gold'},royal:{name:'درع ملكي ذهبي',price:13,currency:'diamond'}
 },
 wskin: {
  obsidian:{name:'أسود تكتيكي',price:0,currency:'gold'},gold:{name:'ذهب ملكي',price:13,currency:'diamond'},cyber:{name:'سايبر أزرق',price:600,currency:'gold'},crimson:{name:'قرمزي ناري',price:900,currency:'gold'},emerald:{name:'زمردي سام',price:600,currency:'gold'},arctic:{name:'بلاتينيوم جليدي',price:300,currency:'gold'}
 }
};
const STARTER_ITEMS = ['weapon:vanguard','character:kaen','dance:moonwalk','dance:chill','outfit:shadow','armor:light','wskin:obsidian'];

function reply(res,status,data){if(res.writableEnded)return;res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
function bodyJson(req,maxBytes=32768){return new Promise((resolve,reject)=>{let raw='';req.on('data',chunk=>{raw+=chunk;if(raw.length>maxBytes){reject(new Error('الطلب كبير جداً'));req.destroy();}});req.on('end',()=>{try{resolve(raw?JSON.parse(raw):{});}catch{reject(new Error('بيانات غير صحيحة'));}});req.on('error',reject);});}
function tokenHash(token){return crypto.createHash('sha256').update(String(token)).digest('hex');}
function unavailable(res){if(pool)return false;reply(res,503,{error:'قاعدة بيانات الاقتصاد غير مربوطة بعد. أضف DATABASE_URL في إعدادات الخدمة.'});return true;}

async function ensureSchema(){
 if(!pool)throw new Error('DATABASE_URL is not configured');
 if(!schemaReady)schemaReady=pool.query(`
 CREATE TABLE IF NOT EXISTS sa_players(id TEXT PRIMARY KEY,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS sa_sessions(token_hash TEXT PRIMARY KEY,player_id TEXT NOT NULL REFERENCES sa_players(id) ON DELETE CASCADE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS sa_wallets(player_id TEXT PRIMARY KEY REFERENCES sa_players(id) ON DELETE CASCADE,gold BIGINT NOT NULL DEFAULT 500 CHECK(gold>=0),diamonds BIGINT NOT NULL DEFAULT 0 CHECK(diamonds>=0),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS sa_inventory(player_id TEXT NOT NULL REFERENCES sa_players(id) ON DELETE CASCADE,item_kind TEXT NOT NULL,item_id TEXT NOT NULL,acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(player_id,item_kind,item_id));
 CREATE TABLE IF NOT EXISTS sa_transactions(id BIGSERIAL PRIMARY KEY,player_id TEXT NOT NULL REFERENCES sa_players(id) ON DELETE CASCADE,currency TEXT NOT NULL CHECK(currency IN ('gold','diamond')),amount BIGINT NOT NULL,reason TEXT NOT NULL,reference TEXT UNIQUE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS sa_daily_claims(player_id TEXT NOT NULL REFERENCES sa_players(id) ON DELETE CASCADE,claim_date DATE NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(player_id,claim_date));
 CREATE TABLE IF NOT EXISTS sa_daily_progress(player_id TEXT PRIMARY KEY REFERENCES sa_players(id) ON DELETE CASCADE,streak_day INTEGER NOT NULL DEFAULT 0 CHECK(streak_day BETWEEN 0 AND 7),last_claim_date DATE);
 CREATE TABLE IF NOT EXISTS sa_store_offers(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',item_kind TEXT NOT NULL,item_id TEXT NOT NULL,price BIGINT NOT NULL CHECK(price>=0),currency TEXT NOT NULL CHECK(currency IN ('gold','diamond')),starts_at TIMESTAMPTZ,ends_at TIMESTAMPTZ,enabled BOOLEAN NOT NULL DEFAULT TRUE,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE INDEX IF NOT EXISTS sa_sessions_player_idx ON sa_sessions(player_id);
 CREATE INDEX IF NOT EXISTS sa_offers_active_idx ON sa_store_offers(enabled,starts_at,ends_at);
 `);
 try{await schemaReady;}catch(e){schemaReady=null;throw e;}
}
async function getPlayer(req){
 const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
 if(!token||token.length<32)return null;
 const hash=tokenHash(token);
 const q=await pool.query("SELECT player_id FROM sa_sessions WHERE token_hash=$1 AND last_seen>NOW()-INTERVAL '180 days'",[hash]);
 if(!q.rowCount)return null;
 await pool.query('UPDATE sa_sessions SET last_seen=NOW() WHERE token_hash=$1',[hash]);
 return q.rows[0].player_id;
}
async function stateFor(playerId){
 const [w,i]=await Promise.all([
  pool.query('SELECT gold,diamonds FROM sa_wallets WHERE player_id=$1',[playerId]),
  pool.query('SELECT item_kind,item_id FROM sa_inventory WHERE player_id=$1',[playerId])
 ]);
 return {playerId,wallet:{gold:Number(w.rows[0]?.gold||0),diamonds:Number(w.rows[0]?.diamonds||0)},inventory:i.rows.map(x=>x.item_kind+':'+x.item_id)};
}
function catalogPayload(){const rows=[];for(const [kind,items] of Object.entries(CATALOG))for(const [id,item] of Object.entries(items))rows.push({kind,id,name:item.name,price:item.price,currency:item.currency,starter:item.price===0});return rows;}

async function createSession(req,res){
 await bodyJson(req);await ensureSchema();
 let playerId=await getPlayer(req);
 if(playerId)return reply(res,200,await stateFor(playerId));
 playerId=crypto.randomUUID();
 const token=crypto.randomBytes(32).toString('hex');
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('INSERT INTO sa_players(id) VALUES($1)',[playerId]);
  await client.query('INSERT INTO sa_wallets(player_id,gold,diamonds) VALUES($1,500,0)',[playerId]);
  await client.query('INSERT INTO sa_sessions(token_hash,player_id) VALUES($1,$2)',[tokenHash(token),playerId]);
  for(const entry of STARTER_ITEMS){const [kind,id]=entry.split(':');await client.query('INSERT INTO sa_inventory(player_id,item_kind,item_id) VALUES($1,$2,$3)',[playerId,kind,id]);}
  await client.query('COMMIT');
  reply(res,201,{sessionToken:token,...await stateFor(playerId)});
 }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}finally{client.release();}
}
async function purchase(req,res){
 const playerId=await getPlayer(req);
 if(!playerId)return reply(res,401,{error:'جلسة اللاعب غير صالحة. أعد تحميل اللعبة.'});
 const data=await bodyJson(req),kind=String(data.kind||''),id=String(data.id||'');
 const item=CATALOG[kind]&&CATALOG[kind][id];
 if(!item||item.price<=0)return reply(res,400,{error:'هذا العنصر غير متاح للشراء.'});
 const offerQ=await pool.query('SELECT price,currency FROM sa_store_offers WHERE item_kind=$1 AND item_id=$2 AND enabled=TRUE AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>NOW()) ORDER BY updated_at DESC LIMIT 1',[kind,id]);
 const purchasePrice=offerQ.rowCount?Number(offerQ.rows[0].price):item.price;
 const purchaseCurrency=offerQ.rowCount?offerQ.rows[0].currency:item.currency;
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const owned=await client.query('SELECT 1 FROM sa_inventory WHERE player_id=$1 AND item_kind=$2 AND item_id=$3',[playerId,kind,id]);
  if(owned.rowCount){await client.query('ROLLBACK');return reply(res,409,{error:'العنصر مملوك بالفعل.'});}
  const balance=await client.query('SELECT gold,diamonds FROM sa_wallets WHERE player_id=$1 FOR UPDATE',[playerId]);
  if(!balance.rowCount)throw new Error('wallet_missing');
  const col=purchaseCurrency==='diamond'?'diamonds':'gold',amount=Number(balance.rows[0][col]);
  if(amount<purchasePrice){await client.query('ROLLBACK');return reply(res,402,{error:'رصيدك غير كافٍ من '+(col==='gold'?'الذهب':'الماس')+'.'});}
  await client.query('UPDATE sa_wallets SET '+col+'='+col+'-$1,updated_at=NOW() WHERE player_id=$2',[purchasePrice,playerId]);
  await client.query('INSERT INTO sa_inventory(player_id,item_kind,item_id) VALUES($1,$2,$3)',[playerId,kind,id]);
  await client.query('INSERT INTO sa_transactions(player_id,currency,amount,reason,reference) VALUES($1,$2,$3,$4,$5)',[playerId,purchaseCurrency,-purchasePrice,'purchase:'+kind+':'+id,crypto.randomUUID()]);
  await client.query('COMMIT');
  reply(res,200,{ok:true,item:{kind,id,name:item.name},...await stateFor(playerId)});
 }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}finally{client.release();}
}
async function dailyStatus(req,res){
 const playerId=await getPlayer(req);
 if(!playerId)return reply(res,401,{error:'جلسة اللاعب غير صالحة.'});
 await pool.query('INSERT INTO sa_daily_progress(player_id) VALUES($1) ON CONFLICT(player_id) DO NOTHING',[playerId]);
 const q=await pool.query("SELECT p.streak_day,p.last_claim_date,(p.last_claim_date=(NOW() AT TIME ZONE 'UTC')::date) AS claimed_today,(p.last_claim_date=(NOW() AT TIME ZONE 'UTC')::date-1) AS consecutive,EXISTS(SELECT 1 FROM sa_daily_claims c WHERE c.player_id=p.player_id AND c.claim_date=(NOW() AT TIME ZONE 'UTC')::date) AS legacy_claimed_today FROM sa_daily_progress p WHERE p.player_id=$1",[playerId]);
 const row=q.rows[0]||{};
 const claimedToday=!!row.claimed_today||!!row.legacy_claimed_today;
 const nextDay=claimedToday?Number(row.streak_day||1):(row.consecutive?Number(row.streak_day||0)%7+1:1);
 const streakDay=(!claimedToday&&nextDay===1)?0:Number(row.streak_day||0);
 reply(res,200,{claimedToday,streakDay,nextDay,lastClaimDate:row.last_claim_date||null});
}
async function dailyReward(req,res){
 const playerId=await getPlayer(req);
 if(!playerId)return reply(res,401,{error:'جلسة اللاعب غير صالحة.'});
 const rewards=[
  {gold:120,diamonds:3},{gold:160,diamonds:0},{gold:200,diamonds:0},
  {gold:250,diamonds:5},{gold:300,diamonds:0},{gold:400,diamonds:0},{gold:600,diamonds:12}
 ];
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('INSERT INTO sa_daily_progress(player_id) VALUES($1) ON CONFLICT(player_id) DO NOTHING',[playerId]);
  const progress=await client.query("SELECT streak_day,last_claim_date,(last_claim_date=(NOW() AT TIME ZONE 'UTC')::date) AS claimed_today,(last_claim_date=(NOW() AT TIME ZONE 'UTC')::date-1) AS consecutive FROM sa_daily_progress WHERE player_id=$1 FOR UPDATE",[playerId]);
  const previous=progress.rows[0];
  if(previous.claimed_today){
   await client.query('ROLLBACK');
   return reply(res,409,{error:'استلمت مكافأة اليوم بالفعل. عد غداً.',claimedToday:true,streakDay:Number(previous.streak_day||0)});
  }
  const day=previous.consecutive?Number(previous.streak_day||0)%7+1:1;
  const reward=rewards[day-1];
  const claim=await client.query("INSERT INTO sa_daily_claims(player_id,claim_date) VALUES($1,(NOW() AT TIME ZONE 'UTC')::date) ON CONFLICT DO NOTHING RETURNING player_id",[playerId]);
  if(!claim.rowCount){await client.query('ROLLBACK');return reply(res,409,{error:'استلمت مكافأة اليوم بالفعل. عد غداً.',claimedToday:true,streakDay:day});}
  await client.query("UPDATE sa_daily_progress SET streak_day=$2,last_claim_date=(NOW() AT TIME ZONE 'UTC')::date WHERE player_id=$1",[playerId,day]);
  await client.query('UPDATE sa_wallets SET gold=gold+$1,diamonds=diamonds+$2,updated_at=NOW() WHERE player_id=$3',[reward.gold,reward.diamonds,playerId]);
  if(reward.gold)await client.query("INSERT INTO sa_transactions(player_id,currency,amount,reason) VALUES($1,'gold',$2,'daily_reward_day_'||$3)",[playerId,reward.gold,day]);
  if(reward.diamonds)await client.query("INSERT INTO sa_transactions(player_id,currency,amount,reason) VALUES($1,'diamond',$2,'daily_reward_day_'||$3)",[playerId,reward.diamonds,day]);
  await client.query('COMMIT');
  reply(res,200,{ok:true,day,reward,claimedToday:true,streakDay:day,...await stateFor(playerId)});
 }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}finally{client.release();}
}
async function offers(req,res,admin){
 if(req.method==='GET'){
  const sql=admin?"SELECT id,title,description,item_kind AS itemkind,item_id AS itemid,price,currency,starts_at AS startsat,ends_at AS endsat,enabled FROM sa_store_offers ORDER BY updated_at DESC":"SELECT id,title,description,item_kind AS itemkind,item_id AS itemid,price,currency,starts_at AS startsat,ends_at AS endsat,enabled FROM sa_store_offers WHERE enabled=TRUE AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>NOW()) ORDER BY updated_at DESC";
  const q=await pool.query(sql);
  return reply(res,200,{offers:q.rows});
 }
 if(!admin)return reply(res,404,{error:'المسار غير موجود.'});
 if(req.method==='PUT'){
  const data=await bodyJson(req);
  if(!Array.isArray(data.offers)||data.offers.length>40)return reply(res,400,{error:'قائمة العروض غير صالحة.'});
  const client=await pool.connect();
  try{
   await client.query('BEGIN');await client.query('DELETE FROM sa_store_offers');
   for(const x of data.offers){
    const kind=String(x.itemKind||''),id=String(x.itemId||''),base=CATALOG[kind]&&CATALOG[kind][id];
    const currency=x.currency==='diamond'?'diamond':'gold',price=Math.floor(Number(x.price));
    if(!base||!Number.isFinite(price)||price<0||price>1000000)throw new Error('يوجد عرض بعنصر أو سعر غير صالح.');
    const start=x.startsAt?new Date(x.startsAt):null,end=x.endsAt?new Date(x.endsAt):null;
    if((start&&!Number.isFinite(start.getTime()))||(end&&!Number.isFinite(end.getTime()))||(start&&end&&end<=start))throw new Error('تحقق من أوقات العرض.');
    await client.query('INSERT INTO sa_store_offers(id,title,description,item_kind,item_id,price,currency,starts_at,ends_at,enabled) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[String(x.id||crypto.randomUUID()).slice(0,64),String(x.title||base.name).slice(0,100),String(x.description||'').slice(0,240),kind,id,price,currency,start,end,x.enabled!==false]);
   }
   await client.query('COMMIT');return reply(res,200,{ok:true,count:data.offers.length});
  }catch(e){try{await client.query('ROLLBACK');}catch{}throw e;}finally{client.release();}
 }
 return reply(res,405,{error:'طريقة الطلب غير مدعومة.'});
}
async function handle(req,res,pathname,options={}){
 if(!pathname.startsWith('/api/economy/')&&pathname!=='/api/store/offers'&&!pathname.startsWith('/api/admin/store/'))return false;
 if(unavailable(res))return true;
 try{
  await ensureSchema();
  if(pathname==='/api/economy/session'&&req.method==='POST')await createSession(req,res);
  else if(pathname==='/api/economy/state'&&req.method==='GET'){const id=await getPlayer(req);if(!id)reply(res,401,{error:'جلسة اللاعب غير صالحة.'});else reply(res,200,await stateFor(id));}
  else if(pathname==='/api/economy/catalog'&&req.method==='GET')reply(res,200,{items:catalogPayload()});
  else if(pathname==='/api/economy/purchase'&&req.method==='POST')await purchase(req,res);
  else if(pathname==='/api/economy/daily-status'&&req.method==='GET')await dailyStatus(req,res);
  else if(pathname==='/api/economy/daily-reward'&&req.method==='POST')await dailyReward(req,res);
  else if(pathname==='/api/store/offers'&&req.method==='GET')await offers(req,res,false);
  else if(pathname==='/api/admin/store/offers'){if(!options.admin)reply(res,401,{error:'غير مصرح.'});else await offers(req,res,true);}
  else reply(res,404,{error:'المسار غير موجود.'});
 }catch(e){console.error('[economy]',e.message);if(!res.writableEnded)reply(res,500,{error:'تعذر تنفيذ عملية المتجر حالياً.'});}
 return true;
}
module.exports={handle};
