'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const required = [
  'function finishMatch(game, serverResult = null)',
  'serverResult.players',
  'damageDealt',
  'Online.matchPlayers = plist',
  'onlineCombatHudShow();',
  'onlineCombatHudUpdate();',
  'onlineAdsStart();',
  '/api/ads/public?placement=online',
  'finishMatch(App.game, msg)',
  'pr-crown',
  'remote-tag'
];

const pcPage = fs.readFileSync(path.join(root, 'strike_arena-pc.html'), 'utf8');
for (const token of required) {
  assert.ok(pcPage.includes(token), 'strike_arena-pc.html is missing required legacy compatibility feature: ' + token);
}
assert.ok(pcPage.includes('function onlineAdsStop()'), 'strike_arena-pc.html must clean up ad timers');
assert.ok(pcPage.includes('onlineCombatHudStop();'), 'strike_arena-pc.html must clean up the combat HUD');
console.log('[OK] strike_arena-pc.html legacy compatibility contracts');



const mainPage = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const mainRequired = [
  'function updateOnlineMatchHud()',
  'function hideOnlineMatchHud()',
  'g.authoritativeMatchPlayers = wsMsg.players',
  'game.authoritativeMatchPlayers',
  'sb-damage',
  'damageDealt',
  'loadOnlineAds();',
  '/api/ads/public?placement=online',
  'hideOnlineMatchHud();',
  'pr-crown',
  'Offline practice: allow damage to every bot'
];
for (const token of mainRequired) {
  assert.ok(mainPage.includes(token), 'index.html is missing required live/online feature: ' + token);
}
console.log('[OK] index.html authoritative live scoreboard, match HUD, online ads, end results, and offline bot damage');

const mobilePage = fs.readFileSync(path.join(root, 'strike_arena-mobile.html'), 'utf8');
for (const token of [
  'function updateOnlineMatchHud()',
  'function hideOnlineMatchHud()',
  'g.authoritativeMatchPlayers = wsMsg.players',
  'game.authoritativeMatchPlayers',
  'sb-damage',
  'damageDealt',
  'loadOnlineAds();',
  '/api/ads/public?placement=online',
  'hideOnlineMatchHud();',
  'pr-crown',
  'Offline practice: allow damage to every bot',
  '<body class="sa-mobile-edition">',
  'viewport-fit=cover',
  '@media (max-width:900px) and (orientation:portrait)',
  'body.sa-mobile-edition #touchFireBtn',
  'id="quickMatchBtn"',
  'id="storeModal"',
  'id="vaultModal"',
  'function triggerQuickMatch',
  'function translateLanguageTree'
]) {
  assert.ok(mobilePage.includes(token), 'mobile latest-PC sync or touch contract is missing: ' + token);
}
console.log('[OK] mobile latest PC systems, online HUD, portrait layout, touch controls, store and vault');

const adsAdmin = fs.readFileSync(path.join(root, 'ads-admin.html'), 'utf8');
for (const token of ['id="mediaFile"', "api('/api/admin/upload'", 'durationDays', 'durationHours']) {
  assert.ok(adsAdmin.includes(token), 'ads admin is missing: ' + token);
}
const serverPage = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
for (const token of ["p==='/api/admin/upload'", 'function safeAdMediaUrl', "reqPath.startsWith('/uploads/')", 'MAX_AD_UPLOAD_BYTES']) {
  assert.ok(serverPage.includes(token), 'server is missing ad upload feature: ' + token);
}
console.log('[OK] admin device file picker, hour/day scheduling, and protected upload endpoint');

const economyClient = fs.readFileSync(path.join(root, 'economy-client.js'), 'utf8');
const monetization = fs.readFileSync(path.join(root, 'monetization.js'), 'utf8');
assert.ok(economyClient.includes("kind==='char'?'character':kind"), 'vault character IDs must map to the persistent character inventory kind');
assert.ok(economyClient.includes("STARTER_ITEMS.indexOf(key)>=0"), 'offline mode must keep only starter items available instead of unlocking the full catalog');
assert.ok(monetization.includes("if (kind === 'dance' || kind === 'char' || kind === 'weapon') return false;"), 'missing economy service must never mark paid categories as owned');
assert.ok(!monetization.includes("if (kind === 'dance' || kind === 'char' || kind === 'weapon') return true;"), 'monetization must never treat unverified dances, characters, or weapons as owned');
for (const token of ["api('/api/economy/daily-reward','POST',{})", 'function showDailyCalendar(autoOpen)', 'function dailyStatus()', 'showDailyCalendar(true);', 'var DAILY_REWARDS=', 'sa-daily-days', '.item-visual', '.offer-art', "if(old){old.addEventListener('click'"]) {
  assert.ok(economyClient.includes(token), 'economy-client.js is missing login calendar/store presentation: ' + token);
}
assert.ok(economyClient.includes("el('sa-e-daily').onclick=function(){showDailyCalendar(false);};"), 'store daily button must open the calendar without auto-claiming');
const economyService = fs.readFileSync(path.join(root, 'economy-service.js'), 'utf8');
for (const token of ['sa_daily_progress', '/api/economy/daily-status', 'daily_reward_day_']) {
  assert.ok(economyService.includes(token), 'economy service is missing seven-day reward progression: ' + token);
}
for (const page of [mainPage, mobilePage]) {
  assert.ok(page.includes('src="economy-client.js"'), 'PC and mobile must load the same persistent economy client');
}
console.log('[OK] automatic daily login reward, duplicate-claim protection, and store button wiring');

console.log('All client feature contract checks passed.');
