'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');

function reservePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close((err) => err ? reject(err) : resolve(port));
    });
  });
}

function makeClient(url) {
  const ws = new WebSocket(url);
  const queue = [];
  const waiters = [];
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    const index = waiters.findIndex((w) => w.predicate(msg));
    if (index >= 0) {
      const waiter = waiters.splice(index, 1)[0];
      clearTimeout(waiter.timer);
      waiter.resolve(msg);
    } else {
      queue.push(msg);
    }
  });
  const opened = new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  return {
    ws,
    opened,
    send(message) { ws.send(JSON.stringify(message)); },
    waitFor(predicate, timeout = 5000) {
      const index = queue.findIndex(predicate);
      if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
      return new Promise((resolve, reject) => {
        const waiter = { predicate, resolve, reject, timer: null };
        waiter.timer = setTimeout(() => {
          const at = waiters.indexOf(waiter);
          if (at >= 0) waiters.splice(at, 1);
          reject(new Error('Timed out waiting for server message'));
        }, timeout);
        waiters.push(waiter);
      });
    },
    async close() {
      if (ws.readyState === WebSocket.CLOSED) return;
      await new Promise((resolve) => {
        ws.once('close', resolve);
        try { ws.close(); } catch { resolve(); }
      });
    }
  };
}

async function waitForHealth(url, child) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('Server exited before becoming healthy');
    try {
      const response = await fetch(url + '/health');
      if (response.ok) {
        const body = await response.json();
        if (body.ok === true && body.maxPlayersPerRoom === 10) return body;
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Server health endpoint did not become ready');
}

async function run() {
  const port = await reservePort();
  const base = 'http://127.0.0.1:' + port;
  const wsUrl = 'ws://127.0.0.1:' + port;
  const testStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'strike-arena-ads-test-'));
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), NODE_ENV: 'test', ADS_ADMIN_PASSWORD: 'test-admin-password', ADS_DATA_FILE: path.join(testStorage, 'ads-data.json'), ADS_UPLOAD_DIR: path.join(testStorage, 'uploads') },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let serverErrors = '';
  child.stderr.on('data', (chunk) => { serverErrors += chunk.toString(); });
  const clients = [];
  try {
    const health = await waitForHealth(base, child);
    assert.equal(health.service, 'STRIKE ARENA');
    assert.equal(typeof health.databaseConfigured, 'boolean');
    assert.equal(typeof health.adminPanelConfigured, 'boolean');
    console.log('[OK] health endpoint, deployment readiness flags, and 10-player server cap');

    const adsResponse = await fetch(base + '/api/ads/public?placement=online');
    assert.equal(adsResponse.status, 200);
    const adsPayload = await adsResponse.json();
    assert.ok(Array.isArray(adsPayload.ads), 'online ad endpoint must return an ads array');
    console.log('[OK] public online advertising endpoint');

    const unauthUpload = await fetch(base + '/api/admin/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mimeType: 'image/png', dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/mY8AAAAASUVORK5CYII=' }) });
    assert.equal(unauthUpload.status, 401, 'uploads must require an admin session');
    const adminLogin = await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-admin-password' }) });
    assert.equal(adminLogin.status, 200);
    const adminSession = await adminLogin.json();
    const adminHeaders = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminSession.token };
    const uploaded = await fetch(base + '/api/admin/upload', { method: 'POST', headers: adminHeaders, body: JSON.stringify({ mimeType: 'image/png', dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/mY8AAAAASUVORK5CYII=' }) });
    assert.equal(uploaded.status, 201);
    const uploadInfo = await uploaded.json();
    assert.ok(uploadInfo.mediaUrl.startsWith('/uploads/') && uploadInfo.mediaUrl.endsWith('.png'));
    const mediaResponse = await fetch(base + uploadInfo.mediaUrl);
    assert.equal(mediaResponse.status, 200);
    assert.equal(mediaResponse.headers.get('content-type'), 'image/png');
    const beginsAt = new Date(Date.now() - 1000).toISOString();
    const finishesAt = new Date(Date.now() + 27 * 60 * 60 * 1000).toISOString();
    const savedAdResponse = await fetch(base + '/api/admin/ads', { method: 'PUT', headers: adminHeaders, body: JSON.stringify({ ads: [{ id: 'test-upload-ad', title: 'Uploaded test ad', body: '', mediaUrl: uploadInfo.mediaUrl, mediaType: 'image', placement: 'menu', linkUrl: '', buttonText: 'Open', startsAt: beginsAt, endsAt: finishesAt, durationDays: 1, durationHours: 3, enabled: true }] }) });
    assert.equal(savedAdResponse.status, 200);
    const menuAdsResponse = await fetch(base + '/api/ads/public?placement=menu');
    const menuAds = await menuAdsResponse.json();
    assert.equal(menuAds.ads.length, 1);
    assert.equal(menuAds.ads[0].mediaUrl, uploadInfo.mediaUrl);
    const storedAdsResponse = await fetch(base + '/api/admin/ads', { headers: adminHeaders });
    const storedAds = await storedAdsResponse.json();
    assert.equal(storedAds.ads[0].durationDays, 1);
    assert.equal(storedAds.ads[0].durationHours, 3);
    for (let attempt = 0; attempt < 5; attempt++) {
      const rejected = await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'wrong-password' }) });
      assert.equal(rejected.status, 401, 'wrong admin passwords should be rejected');
    }
    const rateLimited = await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'test-admin-password' }) });
    assert.equal(rateLimited.status, 429, 'admin login must temporarily block repeated password guessing');
    assert.ok(Number(rateLimited.headers.get('retry-after')) > 0);
    console.log('[OK] admin login rate limit blocks repeated password guessing');
    console.log('[OK] authenticated device media upload, public media serving, menu ads, and day/hour schedule');

    // Quick-match queue accepts players and places them in the same 5v5 room.
    const quickA = makeClient(wsUrl); clients.push(quickA);
    await quickA.opened;
    quickA.send({ t: 'quick_match', playerId: 'test-quick-a', name: 'QUICK_A', classId: 'vanguard', characterId: 'kaen' });
    const quickAJoined = await quickA.waitFor((m) => m.t === 'room_joined');
    assert.equal(quickAJoined.quickMatch, true);
    const quickAWait = await quickA.waitFor((m) => m.t === 'quick_match_wait');
    assert.equal(quickAWait.maxPlayers, 10);

    const quickB = makeClient(wsUrl); clients.push(quickB);
    await quickB.opened;
    quickB.send({ t: 'quick_match', playerId: 'test-quick-b', name: 'QUICK_B', classId: 'vanguard', characterId: 'kaen' });
    const quickBJoined = await quickB.waitFor((m) => m.t === 'room_joined');
    assert.equal(quickBJoined.roomCode, quickAJoined.roomCode);
    const quickAStarted = await quickA.waitFor((m) => m.t === 'match_start', 24000);
    const quickBStarted = await quickB.waitFor((m) => m.t === 'match_start', 24000);
    assert.equal(quickAStarted.roomCode, quickAJoined.roomCode);
    assert.equal(quickBStarted.roomCode, quickAJoined.roomCode);
    assert.equal(quickAStarted.humanCount, 2);
    assert.equal(quickAStarted.botCount, 8);
    assert.equal(quickAStarted.players.length, 10);
    // A quick-match player who briefly loses mobile connectivity must be able to resume the active match.
    const quickASession = quickAJoined.sessionToken;
    await quickA.close();
    const quickAReconnect = makeClient(wsUrl); clients.push(quickAReconnect);
    await quickAReconnect.opened;
    quickAReconnect.send({ t: 'join_room', playerId: 'test-quick-a', sessionToken: quickASession, roomCode: quickAJoined.roomCode, name: 'QUICK_A' });
    const quickAResumed = await quickAReconnect.waitFor((m) => m.t === 'room_joined', 5000);
    assert.equal(quickAResumed.reconnected, true);
    const quickAResumedMatch = await quickAReconnect.waitFor((m) => m.t === 'match_start', 5000);
    assert.equal(quickAResumedMatch.resume, true);
    await quickAReconnect.close();
    await quickB.close();
    console.log('[OK] quick-match reconnect resumes the active match after a temporary disconnect');
    console.log('[OK] quick-match countdown reaches match_start and fills the 5v5 match with bots');

    // A 1v1 private room: verify team capacity, movement, and server-side hit validation.
    const host = makeClient(wsUrl); clients.push(host);
    await host.opened;
    host.send({ t: 'create_room', playerId: 'test-host', name: 'HOST', teamSize: 1, mapId: 'arena', killLimit: 5 });
    const hostJoined = await host.waitFor((m) => m.t === 'room_joined');
    assert.equal(hostJoined.isHost, true);

    const guest = makeClient(wsUrl); clients.push(guest);
    await guest.opened;
    guest.send({ t: 'join_room', playerId: 'test-guest', name: 'GUEST', roomCode: hostJoined.roomCode });
    const guestJoined = await guest.waitFor((m) => m.t === 'room_joined');
    assert.equal(guestJoined.team, 1);

    host.send({ t: 'start_match', teamSize: 1, killLimit: 5, mapId: 'arena' });
    const started = await host.waitFor((m) => m.t === 'match_start', 7000);
    await guest.waitFor((m) => m.t === 'match_start', 7000);
    assert.equal(started.teamSize, 1);
    assert.equal(started.players.length, 2);
    assert.equal(started.botCount, 0);
    console.log('[OK] private room starts with the selected 1v1 size');

    host.send({
      t: 'move', x: -7.8, y: 0, z: -24,
      vx: 1, vy: 0, vz: 0, yaw: 0,
      crouch: false, prone: false, lean: 0, onGround: true, animState: 'run'
    });
    const moved = await host.waitFor((m) => m.t === 'world_state' && m.players.some((p) => p.id === 'test-host' && Math.abs(p.x + 7.8) < 0.05));
    assert.ok(moved.players.some((p) => p.id === 'test-host'));
    console.log('[OK] server accepts complete movement packets and broadcasts player position');

    const origin = { x: -7.8, y: 1.35, z: -24 };
    const point = { x: -8, y: 1.1, z: 24 };
    const length = Math.hypot(point.x - origin.x, point.y - origin.y, point.z - origin.z);
    const dir = { x: (point.x - origin.x) / length, y: (point.y - origin.y) / length, z: (point.z - origin.z) / length };
    const fire = () => host.send({ t: 'shoot', slot: 'primary', origin, dir, hits: [{ targetId: 'test-guest', point, part: 'body' }] });
    fire();
    const firstHit = await host.waitFor((m) => m.t === 'world_state' && m.players.some((p) => p.id === 'test-guest' && p.shield === 3), 4000);
    assert.ok(firstHit.players.find((p) => p.id === 'test-guest').hp === 150);
    await new Promise((resolve) => setTimeout(resolve, 150));
    fire();
    const secondHit = await host.waitFor((m) => m.t === 'world_state' && m.players.some((p) => p.id === 'test-guest' && p.hp < 150), 4000);
    assert.ok(secondHit.players.find((p) => p.id === 'test-guest').hp < 150);
    console.log('[OK] server validates hit geometry and reduces shield/health');

    // A solo 2v2 room must be completed with three server-controlled bots.
    const botHost = makeClient(wsUrl); clients.push(botHost);
    await botHost.opened;
    botHost.send({ t: 'create_room', playerId: 'test-bot-host', name: 'BOT_HOST', teamSize: 2, mapId: 'arena', killLimit: 5 });
    await botHost.waitFor((m) => m.t === 'room_joined');
    botHost.send({ t: 'start_match', teamSize: 2, killLimit: 5, mapId: 'arena' });
    const botStart = await botHost.waitFor((m) => m.t === 'match_start', 7000);
    assert.equal(botStart.teamSize, 2);
    assert.equal(botStart.humanCount, 1);
    assert.equal(botStart.botCount, 3);
    assert.equal(botStart.players.length, 4);
    const botTestHuman = botStart.players.find((p) => p.id === 'test-bot-host');
    const enemyBotStarts = botStart.players.filter((p) => p.isBot && p.team !== botTestHuman.team);
    assert.ok(enemyBotStarts.length > 0, 'a solo player must have moving enemy bots');
    const botMovement = await botHost.waitFor((m) => m.t === 'world_state' &&
      enemyBotStarts.some((initial) => {
        const current = m.players.find((p) => p.id === initial.id);
        return current && Math.hypot(current.x - initial.x, current.z - initial.z) > 0.12;
      }), 4000);
    assert.ok(botMovement.players.some((p) => p.isBot && p.team !== botTestHuman.team));
    console.log('[OK] server-controlled enemy bots move during matches');
    console.log('[OK] server fills empty private-room slots with balanced bots');

    await botHost.close();

    // Isolate a single server bot so no teammate bot can end the match first.
    const killHost = makeClient(wsUrl); clients.push(killHost);
    await killHost.opened;
    console.log('[BOT REGRESSION] connected');
    killHost.send({ t: 'create_room', playerId: 'test-kill-host', name: 'KILL_HOST', teamSize: 1, mapId: 'arena', killLimit: 1 });
    await killHost.waitFor((m) => m.t === 'room_joined');
    console.log('[BOT REGRESSION] room joined');
    killHost.send({ t: 'start_match', teamSize: 1, killLimit: 1, mapId: 'arena' });
    const killStart = await killHost.waitFor((m) => m.t === 'match_start', 7000);
    console.log('[BOT REGRESSION] match started');
    assert.equal(killStart.humanCount, 1);
    assert.equal(killStart.botCount, 1);
    const shooterId = 'test-kill-host';
    const botTestShooter = killStart.players.find((p) => p.id === shooterId);
    const killBot = killStart.players.find((p) => p.isBot && p.team !== botTestShooter.team);
    assert.ok(killBot, 'the solo player must face one enemy server bot');
    const botTestOrigin = { x: botTestShooter.x, y: (Number(botTestShooter.y) || 0) + 1.35, z: botTestShooter.z };
    const botTestPoint = { x: killBot.x, y: (Number(killBot.y) || 0) + 1.1, z: killBot.z };
    const botTestDx = botTestPoint.x - botTestOrigin.x, botTestDy = botTestPoint.y - botTestOrigin.y, botTestDz = botTestPoint.z - botTestOrigin.z;
    const botTestLength = Math.hypot(botTestDx, botTestDy, botTestDz) || 1;
    const botTestDir = { x: botTestDx / botTestLength, y: botTestDy / botTestLength, z: botTestDz / botTestLength };
    let confirmedKill = null;
    for (let shotIndex = 0; shotIndex < 12 && !confirmedKill; shotIndex++) {
      killHost.send({ t: 'shoot', slot: 'primary', origin: botTestOrigin, dir: botTestDir, hits: [{ targetId: killBot.id, point: botTestPoint, part: 'body' }] });
      const hit = await killHost.waitFor((m) => m.t === 'player_hit' &&
        m.shooterId === shooterId && m.targetId === killBot.id, 1400);
      console.log('[BOT REGRESSION] hit', shotIndex + 1, 'hp=', hit.hp, 'damage=', hit.dmg);
      assert.ok(hit.dmg > 0, 'accepted bot hit must report positive damage');
      if (hit.hp <= 0) {
        confirmedKill = await killHost.waitFor((m) => m.t === 'player_killed' &&
          m.killerId === shooterId && m.victimId === killBot.id, 1800);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    }
    assert.ok(confirmedKill, 'the enemy bot should die from repeated confirmed shots');
    const matchEnd = await killHost.waitFor((m) => m.t === 'match_end' && Array.isArray(m.players), 2200);
    const finalShooter = matchEnd.players.find((p) => p.id === shooterId);
    const finalBot = matchEnd.players.find((p) => p.id === killBot.id);
    assert.equal(finalShooter.kills, 1);
    assert.ok(finalShooter.damageDealt > 0);
    assert.equal(finalBot.deaths, 1);
    assert.ok(finalBot.damageTaken > 0);
    console.log('[OK] server bot dies from valid shots and match-end stats contain kills/damage');

  } finally {
    for (const client of clients) await client.close().catch(() => {});
    child.kill();
    await new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once('exit', resolve);
      setTimeout(resolve, 1500);
    });
    fs.rmSync(testStorage, { recursive: true, force: true });
    if (serverErrors) process.stderr.write(serverErrors);
  }
}

run().catch((error) => {
  process.stderr.write('[INTEGRATION TEST FAILED] ' + (error.stack || error.message) + '\n');
  process.exitCode = 1;
});
