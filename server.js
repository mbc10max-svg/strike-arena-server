'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT || 8080);
const MAX_PLAYERS = 10;
const MAX_TEAM_SIZE = 5;
const MAX_MESSAGE_BYTES = 32 * 1024;
const TICK_MS = 50; // 20 Hz authoritative tick
const RECONNECT_GRACE_MS = 45000; // 45s reconnect window
const RESPAWN_DELAY_MS = 4000;
const SPAWN_PROTECT_MS = 4000;
const DEFAULT_MATCH_TIME = 300;
const DEFAULT_KILL_LIMIT = 30;
const HTML_PATH = path.join(__dirname, 'strike_arena-pc.html');

// Authoritative weapon table matching client CLASSES + pistol + knife
const WEAPONS = {
  vanguard:  { name: 'VANGUARD',  icon: 'AR',  dmg: 26,  head: 2.1,  legs: 0.8,  rpm: 620,  mag: 30,  reloadMs: 2000, range: 150, pellets: 1 },
  phantom:   { name: 'PHANTOM',   icon: 'SR',  dmg: 115, head: 2.0,  legs: 0.75, rpm: 52,   mag: 5,   reloadMs: 3000, range: 320, pellets: 1 },
  viper:     { name: 'VIPER',     icon: 'SMG', dmg: 16,  head: 1.8,  legs: 0.8,  rpm: 920,  mag: 35,  reloadMs: 1700, range: 95,  pellets: 1 },
  breacher:  { name: 'BREACHER',  icon: 'SG',  dmg: 14,  head: 1.3,  legs: 0.7,  rpm: 80,   mag: 6,   reloadMs: 2600, range: 48,  pellets: 9 },
  specter:   { name: 'SPECTER',   icon: 'DMR', dmg: 42,  head: 2.2,  legs: 0.8,  rpm: 360,  mag: 20,  reloadMs: 1850, range: 210, pellets: 1 },
  titan:     { name: 'TITAN',     icon: 'LMG', dmg: 21,  head: 1.75, legs: 0.8,  rpm: 540,  mag: 80,  reloadMs: 3100, range: 140, pellets: 1 },
  ronin:     { name: 'RONIN',     icon: 'SMG', dmg: 19,  head: 1.9,  legs: 0.8,  rpm: 780,  mag: 32,  reloadMs: 1400, range: 110, pellets: 1 },
  blazer:    { name: 'BLAZER',    icon: 'SG',  dmg: 11,  head: 1.35, legs: 0.7,  rpm: 210,  mag: 8,   reloadMs: 2300, range: 44,  pellets: 8 },
  havoc:     { name: 'HAVOC',     icon: 'AR',  dmg: 25,  head: 1.9,  legs: 0.8,  rpm: 760,  mag: 36,  reloadMs: 1800, range: 165, pellets: 1 },
  deadeye:   { name: 'DEADEYE',   icon: 'SR',  dmg: 92,  head: 2.4,  legs: 0.75, rpm: 105,  mag: 7,   reloadMs: 2600, range: 380, pellets: 1 },
  warden:    { name: 'WARDEN',    icon: 'SG',  dmg: 24,  head: 1.4,  legs: 0.7,  rpm: 75,   mag: 8,   reloadMs: 2700, range: 85,  pellets: 6 },
  maul:      { name: 'MAUL',      icon: 'GL',  dmg: 58,  head: 1.1,  legs: 0.7,  rpm: 130,  mag: 4,   reloadMs: 3000, range: 190, pellets: 1 },
  lance:     { name: 'LANCE',     icon: 'RG',  dmg: 85,  head: 2.2,  legs: 0.7,  rpm: 48,   mag: 6,   reloadMs: 2800, range: 340, pellets: 1 },
  crossbow:  { name: 'CROSSBOW',  icon: 'CB',  dmg: 72,  head: 1.8,  legs: 0.9,  rpm: 65,   mag: 8,   reloadMs: 2900, range: 170, pellets: 1 },
  pyro:      { name: 'PYRO',      icon: 'FL',  dmg: 7,   head: 1.2,  legs: 0.85, rpm: 620,  mag: 60,  reloadMs: 3400, range: 42,  pellets: 3 },
  rocket:    { name: 'ROCKET',    icon: 'RK',  dmg: 95,  head: 1.0,  legs: 0.6,  rpm: 55,   mag: 2,   reloadMs: 3600, range: 200, pellets: 1 },
  lever:     { name: 'LEVER',     icon: 'LV',  dmg: 62,  head: 2.0,  legs: 0.8,  rpm: 150,  mag: 10,  reloadMs: 2400, range: 190, pellets: 1 },
  minigun:   { name: 'MINIGUN',   icon: 'MG',  dmg: 12,  head: 1.6,  legs: 0.85, rpm: 1250, mag: 150, reloadMs: 4200, range: 130, pellets: 1 },
  arcweaver: { name: 'ARCWEAVER', icon: 'AW',  dmg: 14,  head: 1.7,  legs: 0.8,  rpm: 880,  mag: 40,  reloadMs: 2200, range: 130, pellets: 1 },
  snare:     { name: 'SNARE',     icon: 'SN',  dmg: 34,  head: 1.3,  legs: 0.9,  rpm: 92,   mag: 6,   reloadMs: 2800, range: 170, pellets: 1 },
  pistol:    { name: 'SIDEARM',   icon: 'HG',  dmg: 24,  head: 1.9,  legs: 0.8,  rpm: 420,  mag: 15,  reloadMs: 1400, range: 90,  pellets: 1 },
  knife:     { name: 'KNIFE',     icon: 'KN',  dmg: 65,  head: 1.2,  legs: 1.0,  rpm: 175,  mag: 999, reloadMs: 0,    range: 3.2, pellets: 1 }
};

const VALID_MAPS = new Set([
  'room-arena', 'room-neon', 'room-oasis',
  'bazaar', 'oasis', 'cyber', 'frost', 'canyon', 'forest', 'bunker'
]);

// Base spawn points matching client buildArenaWorld
const BASE_SPAWNS = [
  { x: 0, z: 18 }, { x: -36, z: 4 }, { x: 36, z: 4 }, { x: 0, z: -24 },
  { x: -36, z: 38 }, { x: 40, z: 18 }, { x: -12, z: 32 }, { x: 16, z: -34 },
  { x: 40, z: -8 }, { x: -40, z: 2 }, { x: 12, z: 8 }, { x: -14, z: -12 }
];
const SORTED_SPAWNS = BASE_SPAWNS.slice().sort((a, b) => a.z - b.z);
const TEAM_SPAWNS = {
  0: SORTED_SPAWNS.slice(-6), // BLUE
  1: SORTED_SPAWNS.slice(0, 6)  // RED
};

const rooms = new Map();

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function sanitizeName(name) {
  const s = String(name || 'PLAYER').trim().replace(/[<>]/g, '').slice(0, 18);
  return s || 'PLAYER';
}

function sanitizeRoomCode(code) {
  return String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function sendJson(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function broadcastRoom(room, obj, excludePlayerId = null) {
  const raw = JSON.stringify(obj);
  for (const p of room.players.values()) {
    if (excludePlayerId && p.id === excludePlayerId) continue;
    if (p.connected && p.ws && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(raw);
    }
  }
}

function getTeamCounts(room) {
  let blue = 0;
  let red = 0;
  for (const p of room.players.values()) {
    if (p.team === 0) blue++;
    else red++;
  }
  return [blue, red];
}

function assignBalancedTeam(room) {
  const [blue, red] = getTeamCounts(room);
  if (blue <= red && blue < MAX_TEAM_SIZE) return 0;
  if (red < MAX_TEAM_SIZE) return 1;
  if (blue < MAX_TEAM_SIZE) return 0;
  return 0;
}

function pickSpawnForPlayer(room, team, indexOffset = 0) {
  const pool = TEAM_SPAWNS[team] || TEAM_SPAWNS[0];
  const sp = pool[indexOffset % pool.length] || { x: 0, z: 0 };
  const offsets = [[-2, 0], [0, 1.8], [2, 0], [0, -1.8], [1.4, 1.4]];
  const off = offsets[indexOffset % offsets.length];
  return {
    x: sp.x + off[0],
    y: 0,
    z: sp.z + off[1],
    yaw: Math.atan2(sp.x, sp.z)
  };
}

function serializeLobbyState(room) {
  const players = [];
  for (const p of room.players.values()) {
    players.push({
      id: p.id,
      name: p.name,
      team: p.team,
      ready: p.ready,
      isHost: p.id === room.hostId,
      connected: p.connected,
      classId: p.classId,
      characterId: p.characterId
    });
  }
  return {
    t: 'lobby_state',
    roomCode: room.code,
    hostId: room.hostId,
    mapId: room.mapId,
    killLimit: room.killLimit,
    maxPlayers: MAX_PLAYERS,
    teamSize: MAX_TEAM_SIZE,
    phase: room.phase,
    countdownSec: room.lobbyCountdown > 0 ? Math.ceil(room.lobbyCountdown) : 0,
    playerCount: room.players.size,
    players
  };
}

function serializeWorldState(room) {
  const players = [];
  for (const p of room.players.values()) {
    players.push({
      id: p.id,
      name: p.name,
      team: p.team,
      classId: p.classId,
      characterId: p.characterId,
      slot: p.weaponSlot,
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
      z: Math.round(p.z * 100) / 100,
      yaw: Math.round(p.yaw * 1000) / 1000,
      pitch: Math.round(p.pitch * 1000) / 1000,
      vx: Math.round(p.vx * 100) / 100,
      vy: Math.round(p.vy * 100) / 100,
      vz: Math.round(p.vz * 100) / 100,
      crouch: p.crouch ? 1 : 0,
      prone: p.prone ? 1 : 0,
      lean: Math.round((p.lean || 0) * 100) / 100,
      onGround: p.onGround ? 1 : 0,
      anim: p.animState || 'idle',
      hp: Math.round(p.hp),
      maxHp: p.maxHp,
      shield: Math.round(p.shield),
      alive: p.alive ? 1 : 0,
      kills: p.kills,
      deaths: p.deaths,
      connected: p.connected ? 1 : 0
    });
  }
  return {
    t: 'world_state',
    roomCode: room.code,
    phase: room.phase,
    timeLeft: Math.max(0, Math.round(room.timeLeft * 10) / 10),
    killLimit: room.killLimit,
    teamScore: [room.teamScore[0], room.teamScore[1]],
    players
  };
}

function createPlayerRecord(ws, data, team) {
  const classId = WEAPONS[data.classId] ? data.classId : 'vanguard';
  const w = WEAPONS[classId];
  return {
    id: data.playerId,
    sessionToken: data.sessionToken,
    ws,
    connected: true,
    disconnectedAt: 0,
    name: sanitizeName(data.name),
    classId,
    characterId: String(data.characterId || 'kaen').slice(0, 24),
    weaponSlot: 'primary',
    team,
    ready: false,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    crouch: false,
    prone: false,
    lean: 0,
    onGround: true,
    animState: 'idle',
    hp: 150,
    maxHp: 150,
    shield: 25,
    alive: true,
    kills: 0,
    deaths: 0,
    ammo: w.mag,
    pistolAmmo: WEAPONS.pistol.mag,
    grenades: 2,
    lastShotAt: 0,
    reloadingUntil: 0,
    respawnAt: 0,
    spawnProtectUntil: 0,
    lastMoveAt: Date.now()
  };
}

function getOrCreateRoom(code, hostId, mapId, killLimit) {
  const room = {
    code,
    hostId,
    mapId: VALID_MAPS.has(mapId) ? mapId : 'room-arena',
    killLimit: clamp(Number(killLimit) || DEFAULT_KILL_LIMIT, 5, 100),
    teamSize: MAX_TEAM_SIZE,
    phase: 'lobby', // 'lobby' | 'countdown' | 'playing' | 'ended'
    lobbyCountdown: 0,
    timeLeft: DEFAULT_MATCH_TIME,
    teamScore: [0, 0],
    players: new Map(),
    createdAt: Date.now(),
    lastTickAt: Date.now()
  };
  rooms.set(code, room);
  return room;
}

function startLobbyCountdown(room, seconds = 3) {
  if (room.phase !== 'lobby') return;
  room.phase = 'countdown';
  room.lobbyCountdown = seconds;
  broadcastRoom(room, {
    t: 'lobby_countdown',
    seconds: Math.ceil(room.lobbyCountdown),
    mapId: room.mapId,
    killLimit: room.killLimit
  });
  broadcastRoom(room, serializeLobbyState(room));
}

function checkAutoStart(room) {
  if (room.phase !== 'lobby') return;
  const connected = Array.from(room.players.values()).filter((p) => p.connected);
  if (connected.length === 0) return;
  if (connected.length >= MAX_PLAYERS) {
    startLobbyCountdown(room, 3);
    return;
  }
  if (connected.length >= 2 && connected.every((p) => p.ready)) {
    startLobbyCountdown(room, 3);
  }
}

function beginMatch(room) {
  room.phase = 'playing';
  room.lobbyCountdown = 0;
  room.timeLeft = DEFAULT_MATCH_TIME;
  room.teamScore = [0, 0];
  const now = Date.now();
  const teamIdx = [0, 0];
  const assignments = {};

  for (const p of room.players.values()) {
    const idx = teamIdx[p.team]++;
    const sp = pickSpawnForPlayer(room, p.team, idx);
    const w = WEAPONS[p.classId] || WEAPONS.vanguard;
    p.x = sp.x;
    p.y = sp.y;
    p.z = sp.z;
    p.yaw = sp.yaw;
    p.pitch = 0;
    p.vx = 0;
    p.vy = 0;
    p.vz = 0;
    p.crouch = false;
    p.onGround = true;
    p.animState = 'idle';
    p.hp = p.maxHp;
    p.shield = 25;
    p.alive = true;
    p.kills = 0;
    p.deaths = 0;
    p.weaponSlot = 'primary';
    p.ammo = w.mag;
    p.pistolAmmo = WEAPONS.pistol.mag;
    p.grenades = 2;
    p.respawnAt = 0;
    p.reloadingUntil = 0;
    p.spawnProtectUntil = now + SPAWN_PROTECT_MS;
    p.lastMoveAt = now;
    assignments[p.id] = p.team;
  }

  broadcastRoom(room, {
    t: 'match_start',
    roomCode: room.code,
    mapId: room.mapId,
    killLimit: room.killLimit,
    teamSize: MAX_TEAM_SIZE,
    timeLeft: room.timeLeft,
    assignments
  });
  broadcastRoom(room, serializeWorldState(room));
}

function endMatch(room, reason = 'score') {
  if (room.phase === 'ended') return;
  room.phase = 'ended';
  const rows = Array.from(room.players.values())
    .sort((a, b) => (b.kills - a.kills) || (a.deaths - b.deaths) || a.name.localeCompare(b.name))
    .map((p, idx) => ({
      rank: idx + 1,
      id: p.id,
      name: p.name,
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      alive: p.alive,
      kd: (p.kills / Math.max(1, p.deaths)).toFixed(2)
    }));
  const winnerTeam = room.teamScore[0] > room.teamScore[1] ? 0 : (room.teamScore[1] > room.teamScore[0] ? 1 : -1);
  broadcastRoom(room, {
    t: 'match_end',
    reason,
    teamScore: [room.teamScore[0], room.teamScore[1]],
    winnerTeam,
    rows,
    timeLeft: Math.max(0, Math.round(room.timeLeft))
  });
}

function rayToTargetHit(origin, dir, target, maxRange) {
  // Normalize direction
  const dx = Number(dir.x) || 0;
  const dy = Number(dir.y) || 0;
  const dz = Number(dir.z) || 0;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.0001) return { hit: false, dist: Infinity };
  const nx = dx / len;
  const ny = dy / len;
  const nz = dz / len;

  const ox = Number(origin.x) || 0;
  const oy = Number(origin.y) || 0;
  const oz = Number(origin.z) || 0;

  // Target center at chest height
  const tx = target.x;
  const ty = target.y + 1.05;
  const tz = target.z;

  const vx = tx - ox;
  const vy = ty - oy;
  const vz = tz - oz;

  const along = vx * nx + vy * ny + vz * nz;
  if (along < 0 || along > maxRange + 2.5) return { hit: false, dist: Infinity };

  const cx = ox + nx * along;
  const cy = oy + ny * along;
  const cz = oz + nz * along;

  const horizDist = Math.hypot(cx - tx, cz - tz);
  const vertDist = Math.abs(cy - ty);

  // Generous capsule tolerance to account for 20Hz interpolation & latency
  const hit = horizDist <= 1.25 && vertDist <= 1.35;
  return { hit, dist: along };
}

function applyAuthoritativeDamage(room, shooter, target, rawDmg, hitPart, weaponName, weaponIcon, hitPoint) {
  const now = Date.now();
  if (!target.alive || room.phase !== 'playing') return;
  if (now < target.spawnProtectUntil) return;
  if (shooter && shooter.team === target.team && shooter.id !== target.id) return;

  let dmg = Math.max(1, rawDmg);
  let remaining = dmg;
  if (target.shield > 0) {
    const absorbed = Math.min(target.shield, remaining);
    target.shield -= absorbed;
    remaining -= absorbed;
  }
  if (remaining > 0) {
    target.hp = Math.max(0, target.hp - remaining);
  }

  broadcastRoom(room, {
    t: 'player_hit',
    shooterId: shooter ? shooter.id : null,
    shooterName: shooter ? shooter.name : 'ARENA',
    shooterTeam: shooter ? shooter.team : -1,
    targetId: target.id,
    dmg: Math.round(dmg * 10) / 10,
    headshot: hitPart === 'head',
    hp: Math.round(target.hp),
    shield: Math.round(target.shield),
    weapon: weaponName,
    icon: weaponIcon,
    point: hitPoint || { x: target.x, y: target.y + 1.2, z: target.z }
  });

  if (target.hp <= 0) {
    target.alive = false;
    target.hp = 0;
    target.deaths += 1;
    target.respawnAt = now + RESPAWN_DELAY_MS;
    if (shooter && shooter.id !== target.id) {
      shooter.kills += 1;
      room.teamScore[shooter.team] += 1;
    }

    broadcastRoom(room, {
      t: 'player_killed',
      killerId: shooter ? shooter.id : null,
      killerName: shooter ? shooter.name : 'ARENA',
      killerTeam: shooter ? shooter.team : -1,
      killerKills: shooter ? shooter.kills : 0,
      victimId: target.id,
      victimName: target.name,
      victimTeam: target.team,
      victimDeaths: target.deaths,
      weapon: weaponName,
      icon: weaponIcon,
      headshot: hitPart === 'head',
      teamScore: [room.teamScore[0], room.teamScore[1]]
    });

    if (shooter && room.teamScore[shooter.team] >= room.killLimit) {
      endMatch(room, 'kill_limit');
    }
  }
}

function handleDisconnect(ws, permanent = false) {
  const roomCode = ws.roomCode;
  const playerId = ws.playerId;
  if (!roomCode || !playerId) return;
  const room = rooms.get(roomCode);
  if (!room) return;
  const player = room.players.get(playerId);
  if (!player || player.ws !== ws) return;

  ws.roomCode = null;
  ws.playerId = null;

  if (permanent || room.phase === 'lobby') {
    room.players.delete(playerId);
    if (room.hostId === playerId) {
      const next = Array.from(room.players.values()).find((p) => p.connected) || room.players.values().next().value;
      room.hostId = next ? next.id : null;
    }
    if (room.players.size === 0) {
      rooms.delete(roomCode);
      return;
    }
    broadcastRoom(room, { t: 'player_left', id: playerId, name: player.name });
    broadcastRoom(room, serializeLobbyState(room));
  } else {
    player.connected = false;
    player.disconnectedAt = Date.now();
    player.ws = null;
    if (room.hostId === playerId) {
      const next = Array.from(room.players.values()).find((p) => p.connected);
      if (next) room.hostId = next.id;
    }
    broadcastRoom(room, { t: 'player_disconnected', id: playerId, name: player.name });
    const anyConnected = Array.from(room.players.values()).some((p) => p.connected);
    if (!anyConnected) {
      // Keep room briefly for reconnects, cleaned up in tick loop
    }
  }
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/health') {
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*'
    });
    res.end(JSON.stringify({
      ok: true,
      service: 'STRIKE ARENA authoritative 5v5 server',
      rooms: rooms.size,
      maxPlayersPerRoom: MAX_PLAYERS,
      teamSize: MAX_TEAM_SIZE
    }));
    return;
  }
  if (urlPath === '/' || urlPath === '/strike_arena-pc.html' || urlPath === '/play') {
    fs.readFile(HTML_PATH, (err, data) => {
      if (err) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Game client file not found');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

const wss = new WebSocketServer({ server, maxPayload: MAX_MESSAGE_BYTES });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.rateTimes = [];
  ws.on('pong', () => { ws.isAlive = true; });

  sendJson(ws, { t: 'welcome', serverTime: Date.now(), maxPlayers: MAX_PLAYERS, teamSize: MAX_TEAM_SIZE });

  ws.on('message', (raw) => {
    if (raw.length > MAX_MESSAGE_BYTES) {
      ws.close(1009, 'Message too large');
      return;
    }
    const now = Date.now();
    ws.rateTimes = ws.rateTimes.filter((t) => now - t < 1000);
    if (ws.rateTimes.length >= 90) return;
    ws.rateTimes.push(now);

    let msg;
    try { msg = JSON.parse(raw.toString()); } catch (_) { return; }
    if (!msg || typeof msg.t !== 'string') return;

    if (msg.t === 'ping') {
      sendJson(ws, { t: 'pong', ts: msg.ts, serverTime: now });
      return;
    }

    if (msg.t === 'create_room' || msg.t === 'join_room') {
      const playerId = String(msg.playerId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || ('p_' + crypto.randomBytes(4).toString('hex'));
      const sessionToken = String(msg.sessionToken || '').slice(0, 64) || crypto.randomBytes(12).toString('hex');
      let roomCode = sanitizeRoomCode(msg.roomCode);

      if (msg.t === 'create_room') {
        if (!roomCode || roomCode.length < 4) roomCode = generateRoomCode();
        if (rooms.has(roomCode)) {
          sendJson(ws, { t: 'error', code: 'ROOM_EXISTS', message: 'رمز الغرفة مستخدم بالفعل — اختر رمزاً آخر أو انضم للغرفة' });
          return;
        }
        const room = getOrCreateRoom(roomCode, playerId, msg.mapId, msg.killLimit);
        const player = createPlayerRecord(ws, { ...msg, playerId, sessionToken }, 0);
        room.players.set(playerId, player);
        ws.roomCode = roomCode;
        ws.playerId = playerId;
        sendJson(ws, { t: 'room_joined', roomCode, playerId, sessionToken, team: player.team, isHost: true });
        broadcastRoom(room, serializeLobbyState(room));
        return;
      }

      // join_room
      if (!roomCode || roomCode.length < 4) {
        sendJson(ws, { t: 'error', code: 'INVALID_ROOM', message: 'رمز الغرفة يجب أن يكون 4 أحرف على الأقل' });
        return;
      }
      const room = rooms.get(roomCode);
      if (!room) {
        sendJson(ws, { t: 'error', code: 'ROOM_NOT_FOUND', message: 'الغرفة غير موجودة — تأكد من الرمز أو أنشئ غرفة جديدة' });
        return;
      }

      // Reconnect check by sessionToken or playerId
      let existing = null;
      for (const p of room.players.values()) {
        if ((msg.sessionToken && p.sessionToken === msg.sessionToken) || p.id === playerId) {
          existing = p;
          break;
        }
      }

      if (existing) {
        if (existing.ws && existing.ws !== ws) {
          try { existing.ws.close(4001, 'Reconnected from another session'); } catch (_) {}
        }
        existing.ws = ws;
        existing.connected = true;
        existing.disconnectedAt = 0;
        if (msg.name) existing.name = sanitizeName(msg.name);
        ws.roomCode = roomCode;
        ws.playerId = existing.id;
        if (!room.hostId) room.hostId = existing.id;

        sendJson(ws, {
          t: 'room_joined',
          roomCode,
          playerId: existing.id,
          sessionToken: existing.sessionToken,
          team: existing.team,
          isHost: room.hostId === existing.id,
          reconnected: true
        });
        broadcastRoom(room, { t: 'player_reconnected', id: existing.id, name: existing.name });
        broadcastRoom(room, serializeLobbyState(room));
        if (room.phase === 'playing' || room.phase === 'countdown') {
          const assignments = {};
          for (const p of room.players.values()) assignments[p.id] = p.team;
          sendJson(ws, {
            t: 'match_start',
            roomCode: room.code,
            mapId: room.mapId,
            killLimit: room.killLimit,
            teamSize: MAX_TEAM_SIZE,
            timeLeft: room.timeLeft,
            assignments,
            reconnected: true
          });
          sendJson(ws, serializeWorldState(room));
        }
        return;
      }

      if (room.players.size >= MAX_PLAYERS) {
        sendJson(ws, { t: 'error', code: 'ROOM_FULL', message: 'الغرفة ممتلئة (10/10 لاعبين)' });
        return;
      }

      const team = assignBalancedTeam(room);
      const player = createPlayerRecord(ws, { ...msg, playerId, sessionToken }, team);
      if (room.phase === 'playing') {
        const sp = pickSpawnForPlayer(room, team, room.players.size);
        player.x = sp.x;
        player.y = sp.y;
        player.z = sp.z;
        player.yaw = sp.yaw;
        player.spawnProtectUntil = now + SPAWN_PROTECT_MS;
      }
      room.players.set(playerId, player);
      ws.roomCode = roomCode;
      ws.playerId = playerId;

      sendJson(ws, {
        t: 'room_joined',
        roomCode,
        playerId,
        sessionToken,
        team: player.team,
        isHost: room.hostId === playerId
      });
      broadcastRoom(room, serializeLobbyState(room));

      if (room.phase === 'playing') {
        const assignments = {};
        for (const p of room.players.values()) assignments[p.id] = p.team;
        sendJson(ws, {
          t: 'match_start',
          roomCode: room.code,
          mapId: room.mapId,
          killLimit: room.killLimit,
          teamSize: MAX_TEAM_SIZE,
          timeLeft: room.timeLeft,
          assignments
        });
        sendJson(ws, serializeWorldState(room));
      } else {
        checkAutoStart(room);
      }
      return;
    }

    const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
    const player = room && ws.playerId ? room.players.get(ws.playerId) : null;
    if (!room || !player) return;

    if (msg.t === 'leave_room') {
      handleDisconnect(ws, true);
      return;
    }

    if (msg.t === 'switch_team') {
      if (room.phase !== 'lobby') return;
      const targetTeam = msg.team === 1 ? 1 : 0;
      if (player.team === targetTeam) return;
      const [blue, red] = getTeamCounts(room);
      const count = targetTeam === 0 ? blue : red;
      if (count >= MAX_TEAM_SIZE) {
        sendJson(ws, { t: 'error', code: 'TEAM_FULL', message: 'الفريق ممتلئ (5/5)' });
        return;
      }
      player.team = targetTeam;
      broadcastRoom(room, serializeLobbyState(room));
      return;
    }

    if (msg.t === 'set_ready') {
      if (room.phase !== 'lobby') return;
      player.ready = !!msg.ready;
      broadcastRoom(room, serializeLobbyState(room));
      checkAutoStart(room);
      return;
    }

    if (msg.t === 'update_room_settings') {
      if (room.phase !== 'lobby' || room.hostId !== player.id) return;
      if (msg.mapId && VALID_MAPS.has(msg.mapId)) room.mapId = msg.mapId;
      if (msg.killLimit !== undefined) room.killLimit = clamp(Number(msg.killLimit) || DEFAULT_KILL_LIMIT, 5, 100);
      broadcastRoom(room, serializeLobbyState(room));
      return;
    }

    if (msg.t === 'start_match') {
      if (room.hostId !== player.id) return;
      if (room.phase === 'ended') {
        room.phase = 'lobby';
      }
      if (room.phase !== 'lobby') return;
      if (msg.mapId && VALID_MAPS.has(msg.mapId)) room.mapId = msg.mapId;
      if (msg.killLimit !== undefined) room.killLimit = clamp(Number(msg.killLimit) || DEFAULT_KILL_LIMIT, 5, 100);
      startLobbyCountdown(room, 3);
      return;
    }

    if (msg.t === 'weapon_select') {
      if (msg.classId && WEAPONS[msg.classId] && msg.classId !== player.classId) {
        player.classId = msg.classId;
        player.ammo = WEAPONS[msg.classId].mag;
      }
      if (msg.slot === 'primary' || msg.slot === 'pistol' || msg.slot === 'knife') {
        player.weaponSlot = msg.slot;
      }
      broadcastRoom(room, {
        t: 'player_weapon',
        id: player.id,
        classId: player.classId,
        slot: player.weaponSlot
      }, player.id);
      return;
    }

    if (msg.t === 'reload') {
      if (room.phase !== 'playing' || !player.alive) return;
      const wKey = player.weaponSlot === 'pistol' ? 'pistol' : player.classId;
      const w = WEAPONS[wKey] || WEAPONS.vanguard;
      if (wKey === 'knife') return;
      player.reloadingUntil = now + Math.max(400, w.reloadMs - 250);
      if (player.weaponSlot === 'pistol') player.pistolAmmo = w.mag;
      else player.ammo = w.mag;
      broadcastRoom(room, { t: 'player_reload', id: player.id, slot: player.weaponSlot }, player.id);
      return;
    }

    if (msg.t === 'move') {
      if (room.phase !== 'playing' || !player.alive) return;
      const nx = Number(msg.x);
      const ny = Number(msg.y);
      const nz = Number(msg.z);
      if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) return;

      const cx = clamp(nx, -145, 145);
      const cy = clamp(ny, -4, 32);
      const cz = clamp(nz, -145, 145);

      const dtSec = Math.max(0.02, (now - player.lastMoveAt) / 1000);
      const dist = Math.hypot(cx - player.x, cz - player.z);
      const maxAllowedDist = Math.max(6, 26 * dtSec); // generous dash + lag tolerance
      if (dist > maxAllowedDist && dtSec < 1.5) {
        // Clamp extreme teleportation attempts toward last valid position
        const ratio = maxAllowedDist / dist;
        player.x += (cx - player.x) * ratio;
        player.z += (cz - player.z) * ratio;
      } else {
        player.x = cx;
        player.z = cz;
      }
      player.y = cy;
      player.yaw = Number.isFinite(Number(msg.yaw)) ? Number(msg.yaw) : player.yaw;
      player.pitch = Number.isFinite(Number(msg.pitch)) ? clamp(Number(msg.pitch), -1.55, 1.55) : player.pitch;
      player.vx = Number.isFinite(Number(msg.vx)) ? clamp(Number(msg.vx), -30, 30) : 0;
      player.vy = Number.isFinite(Number(msg.vy)) ? clamp(Number(msg.vy), -30, 30) : 0;
      player.vz = Number.isFinite(Number(msg.vz)) ? clamp(Number(msg.vz), -30, 30) : 0;
      player.crouch = !!msg.crouch;
      player.prone = !!msg.prone;
      player.lean = Number.isFinite(Number(msg.lean)) ? clamp(Number(msg.lean), -1, 1) : 0;
      player.onGround = msg.onGround !== undefined ? !!msg.onGround : true;
      player.animState = String(msg.animState || 'idle').slice(0, 16);
      if (msg.weaponSlot === 'primary' || msg.weaponSlot === 'pistol' || msg.weaponSlot === 'knife') {
        player.weaponSlot = msg.weaponSlot;
      }
      player.lastMoveAt = now;
      return;
    }

    if (msg.t === 'shoot') {
      if (room.phase !== 'playing' || !player.alive) return;
      if (now < player.reloadingUntil) return;

      const slot = msg.slot === 'pistol' ? 'pistol' : (msg.slot === 'knife' ? 'knife' : 'primary');
      const wKey = slot === 'primary' ? player.classId : slot;
      const w = WEAPONS[wKey] || WEAPONS.vanguard;

      const minIntervalMs = (60000 / w.rpm) * 0.72; // slight jitter tolerance
      if (now - player.lastShotAt < minIntervalMs) return;

      if (slot === 'primary') {
        if (player.ammo <= 0) return;
        player.ammo -= 1;
      } else if (slot === 'pistol') {
        if (player.pistolAmmo <= 0) return;
        player.pistolAmmo -= 1;
      }
      player.lastShotAt = now;

      broadcastRoom(room, {
        t: 'player_shoot',
        id: player.id,
        slot,
        classId: player.classId,
        origin: msg.origin || { x: player.x, y: player.y + 1.5, z: player.z },
        dir: msg.dir || { x: 0, y: 0, z: -1 }
      }, player.id);

      // Authoritative hit validation
      const hits = Array.isArray(msg.hits) ? msg.hits : (msg.targetId ? [{ targetId: msg.targetId, part: msg.hitPart, point: msg.hitPoint }] : []);
      if (!hits.length) return;

      const origin = msg.origin && Number.isFinite(Number(msg.origin.x))
        ? { x: Number(msg.origin.x), y: Number(msg.origin.y), z: Number(msg.origin.z) }
        : { x: player.x, y: player.y + 1.55, z: player.z };
      const dir = msg.dir && Number.isFinite(Number(msg.dir.x))
        ? { x: Number(msg.dir.x), y: Number(msg.dir.y), z: Number(msg.dir.z) }
        : { x: -Math.sin(player.yaw), y: 0, z: -Math.cos(player.yaw) };

      const maxHits = Math.min(hits.length, w.pellets || 1);
      for (let i = 0; i < maxHits; i++) {
        const h = hits[i];
        if (!h || !h.targetId) continue;
        const target = room.players.get(String(h.targetId));
        if (!target || !target.alive || target.team === player.team) continue;

        const check = rayToTargetHit(origin, dir, target, w.range);
        if (!check.hit) continue;

        const part = h.part === 'head' ? 'head' : (h.part === 'legs' ? 'legs' : 'body');
        const mult = part === 'head' ? w.head : (part === 'legs' ? w.legs : 1);
        let dmg = w.dmg * mult;
        if (w.pellets > 1) dmg *= clamp(1 - check.dist / 55, 0.3, 1);

        applyAuthoritativeDamage(room, player, target, dmg, part, w.name, w.icon, h.point);
      }
      return;
    }

    if (msg.t === 'grenade_boom') {
      if (room.phase !== 'playing' || !player.alive || player.grenades <= 0) return;
      const bx = Number(msg.x);
      const by = Number(msg.y) || 0;
      const bz = Number(msg.z);
      if (!Number.isFinite(bx) || !Number.isFinite(bz)) return;
      player.grenades -= 1;

      broadcastRoom(room, { t: 'boom', id: player.id, team: player.team, x: bx, y: by, z: bz });

      const radius = 5.2;
      for (const target of room.players.values()) {
        if (!target.alive || target.team === player.team) continue;
        const dist = Math.hypot(target.x - bx, target.z - bz);
        if (dist < radius) {
          const dmg = 75 * (1 - dist / radius) + 8;
          applyAuthoritativeDamage(room, player, target, dmg, 'body', 'GRENADE', 'GR', { x: target.x, y: target.y + 1.0, z: target.z });
        }
      }
    }
  });

  ws.on('close', () => handleDisconnect(ws, false));
  ws.on('error', () => handleDisconnect(ws, false));
});

// 20 Hz Authoritative Simulation Tick
const tickInterval = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    const dt = Math.min(0.25, (now - room.lastTickAt) / 1000);
    room.lastTickAt = now;

    // Clean up expired disconnected players
    for (const [pid, p] of room.players.entries()) {
      if (!p.connected && p.disconnectedAt > 0 && (now - p.disconnectedAt) > RECONNECT_GRACE_MS) {
        room.players.delete(pid);
        if (room.hostId === pid) {
          const next = Array.from(room.players.values()).find((x) => x.connected);
          room.hostId = next ? next.id : null;
        }
        broadcastRoom(room, { t: 'player_left', id: pid, name: p.name });
      }
    }
    if (room.players.size === 0) {
      rooms.delete(code);
      continue;
    }

    if (room.phase === 'countdown') {
      const prevSec = Math.ceil(room.lobbyCountdown);
      room.lobbyCountdown -= dt;
      const nextSec = Math.ceil(room.lobbyCountdown);
      if (nextSec > 0 && nextSec !== prevSec) {
        broadcastRoom(room, { t: 'lobby_countdown', seconds: nextSec, mapId: room.mapId, killLimit: room.killLimit });
      }
      if (room.lobbyCountdown <= 0) {
        beginMatch(room);
      }
      continue;
    }

    if (room.phase === 'playing') {
      room.timeLeft -= dt;

      // Authoritative respawns
      let teamIdx = [0, 0];
      for (const p of room.players.values()) {
        const idx = teamIdx[p.team]++;
        if (!p.alive && p.respawnAt > 0 && now >= p.respawnAt) {
          const sp = pickSpawnForPlayer(room, p.team, idx + p.deaths);
          const w = WEAPONS[p.classId] || WEAPONS.vanguard;
          p.alive = true;
          p.hp = p.maxHp;
          p.shield = 25;
          p.x = sp.x;
          p.y = sp.y;
          p.z = sp.z;
          p.yaw = sp.yaw;
          p.vx = 0;
          p.vy = 0;
          p.vz = 0;
          p.ammo = w.mag;
          p.pistolAmmo = WEAPONS.pistol.mag;
          p.grenades = 2;
          p.respawnAt = 0;
          p.spawnProtectUntil = now + SPAWN_PROTECT_MS;
          broadcastRoom(room, {
            t: 'player_respawned',
            id: p.id,
            x: p.x,
            y: p.y,
            z: p.z,
            yaw: p.yaw,
            hp: p.hp,
            shield: p.shield
          });
        }
      }

      broadcastRoom(room, serializeWorldState(room));

      if (room.timeLeft <= 0) {
        endMatch(room, 'time_limit');
      }
    }
  }
}, TICK_MS);

// WebSocket keepalive ping
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      try { ws.terminate(); } catch (_) {}
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch (_) {}
  }
}, 25000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`STRIKE ARENA authoritative 5v5 server listening on ${PORT}`);
});

process.on('SIGTERM', () => {
  clearInterval(tickInterval);
  clearInterval(heartbeat);
  server.close(() => process.exit(0));
});