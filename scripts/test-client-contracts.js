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

for (const filename of ['strike_arena-pc.html', 'strike_arena-mobile.html']) {
  const source = fs.readFileSync(path.join(root, filename), 'utf8');
  for (const token of required) {
    assert.ok(source.includes(token), filename + ' is missing required online feature: ' + token);
  }
  assert.ok(source.includes('function onlineAdsStop()'), filename + ' must clean up ad timers');
  assert.ok(source.includes('onlineCombatHudStop();'), filename + ' must clean up the combat HUD');
  console.log('[OK] ' + filename + ' online results, damage leaderboard, MVP crown, and ad integration');
}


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
  'function menuAdsStart()',
  '/api/ads/public?placement=menu',
  'body.sa-mobile-edition .sa-mobile-rotate{display:none!important}',
  '@media (max-width:900px) and (orientation:portrait)',
  'body.sa-mobile-edition #touchFireBtn',
  "new URL(raw, window.location.origin)"
]) {
  assert.ok(mobilePage.includes(token), 'mobile portrait/ad contract is missing: ' + token);
}
console.log('[OK] mobile portrait layout, full-screen touch HUD, menu ads and uploaded media URLs');

const adsAdmin = fs.readFileSync(path.join(root, 'ads-admin.html'), 'utf8');
for (const token of ['id="mediaFile"', "api('/api/admin/upload'", 'durationDays', 'durationHours']) {
  assert.ok(adsAdmin.includes(token), 'ads admin is missing: ' + token);
}
const serverPage = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
for (const token of ["p==='/api/admin/upload'", 'function safeAdMediaUrl', "reqPath.startsWith('/uploads/')", 'MAX_AD_UPLOAD_BYTES']) {
  assert.ok(serverPage.includes(token), 'server is missing ad upload feature: ' + token);
}
console.log('[OK] admin device file picker, hour/day scheduling, and protected upload endpoint');

console.log('All client feature contract checks passed.');
