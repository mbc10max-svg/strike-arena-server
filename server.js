'use strict';

const http = require('http');
const { WebSocketServer } = require('ws');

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
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      classId: p.classId,
      characterId: p.characterId,
      slot: p.slot,
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.vx,
      vy: p.vy,
      vz: p.vz,
      yaw: p.yaw,
      crouch: p.crouch,
      prone: p.prone,
      lean: p.lean,
      hp: p.hp,
      maxHp: p.maxHp,
      shield: p.shield,
      alive: p.alive,
      kills: p.kills,
      deaths: p.deaths
    }))
  };
}

function cancelQuickMatchCountdown(room) {
  if (room.quickCountdownTimer) {
    clearInterval(room.quickCountdownTimer);
    room.quickCountdownTimer = null;
  }
}

function scheduleQuickMatchStart(room) {
  if (!room || !room.quickMatch || room.phase !== 'lobby') return;
  const connectedCount = Array.from(room.players.values()).filter((p) => p.connected).length;
  if (connectedCount < MAX_PLAYERS) {
    cancelQuickMatchCountdown(room);
    return;
  }
  if (room.quickCountdownTimer) return;

  let seconds = 3;
  broadcast(room, { t: 'lobby_countdown', seconds, quickMatch: true });
  room.quickCountdownTimer = setInterval(() => {
    if (!rooms.has(room.code) || room.phase !== 'lobby') {
      cancelQuickMatchCountdown(room);
      return;
    }
    const activeCount = Array.from(room.players.values()).filter((p) => p.connected).length;
    if (activeCount < MAX_PLAYERS) {
      cancelQuickMatchCountdown(room);
      broadcast(room, buildLobbyState(room));
      return;
    }
    seconds -= 1;
    if (seconds > 0) {
      broadcast(room, { t: 'lobby_countdown', seconds, quickMatch: true });
      return;
    }
    cancelQuickMatchCountdown(room);
    startMatch(room);
  }, 1000);
}

function startMatch(room) {
  if (room.phase === 'playing') return;
  cancelQuickMatchCountdown(room);
  room.phase = 'playing';
  room.teamScore = [0, 0];
  room.matchEndsAt = Date.now() + 5 * 60 * 1000;

  let bIdx = 0;
  let rIdx = 0;
  for (const p of room.players.values()) {
    const sp = spawnPos(p.team, p.team === 0 ? bIdx++ : rIdx++);
    p.x = sp.x; p.y = sp.y; p.z = sp.z; p.yaw = sp.yaw;
    p.hp = p.maxHp; p.shield = 25; p.alive = true; p.kills = 0; p.deaths = 0;
  }

  broadcast(room, {
    t: 'match_start',
    roomCode: room.code,
    mapId: room.mapId,
    killLimit: room.killLimit,
    teamScore: room.teamScore,
    players: buildWorldState(room).players
  });
}

function endMatch(room) {
  if (room.phase !== 'playing') return;
  room.phase = 'lobby';
  for (const p of room.players.values()) p.ready = false;
  broadcast(room, { t: 'match_end', teamScore: room.teamScore });
  broadcast(room, buildLobbyState(room));
}

function removePlayer(room, playerId, disconnected = false) {
  const p = room.players.get(playerId);
  if (!p) return;
  // Quick-match slots must be freed immediately so another player can fill a disconnect.
  if (disconnected && room.quickMatch) disconnected = false;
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
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === playerId) {
    room.hostId = room.players.keys().next().value;
  }
  broadcast(room, buildLobbyState(room));
  if (room.quickMatch) scheduleQuickMatchStart(room);
}

function getOrCreateRoom(code, hostPlayer, mapId = 'arena', killLimit = 25, quickMatch = false) {
  const room = {
    code,
    hostId: hostPlayer.id,
    quickMatch: !!quickMatch,
    quickCountdownTimer: null,
    mapId,
    killLimit: Number(killLimit) || 25,
    phase: 'lobby',
    teamScore: [0, 0],
    matchEndsAt: 0,
    players: new Map(),
    loop: null
  };
  room.loop = setInterval(() => {
    if (room.phase !== 'playing') return;
    if (Date.now() >= room.matchEndsAt) {
      endMatch(room);
      return;
    }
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

const server = http.createServer((req, res) => {
  const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (reqPath === '/health' || reqPath === '/status') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('STRIKE ARENA WebSocket Server is running.\n');
    return;
  }

  let relPath = reqPath === '/' ? (fs.existsSync(path.join(ROOT_DIR, 'index.html')) ? 'index.html' : 'strike_arena-pc.html') : reqPath.replace(/^\/+/, '');
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(ROOT_DIR, safePath);

  if (!fullPath.startsWith(ROOT_DIR) || safePath === 'server.js' || safePath === 'package.json' || safePath === 'render.yaml') {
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

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  let currentRoom = null;
  let currentPlayerId = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || !msg.t) return;

    if (msg.t === 'ping') {
      send(ws, { t: 'pong', ts: msg.ts });
      return;
    }

    if (msg.t === 'create_room' || msg.t === 'join_room' || msg.t === 'quick_match') {
      const pid = String(msg.playerId || 'p_' + Math.random().toString(36).slice(2, 10));
      const token = String(msg.sessionToken || 'tk_' + Date.now());
      const name = String(msg.name || 'PLAYER').slice(0, 20);
      const classId = String(msg.classId || 'vanguard');
      const characterId = String(msg.characterId || 'kaen');

      let room = null;
      let reconnected = false;
      let isQuick = msg.t === 'quick_match';

      if (msg.t === 'create_room') {
        const code = genRoomCode();
        room = getOrCreateRoom(code, { id: pid }, msg.mapId || 'arena', msg.killLimit || 25);
      } else if (msg.t === 'join_room') {
        const code = String(msg.roomCode || '').trim().toUpperCase();
        room = rooms.get(code);
        if (!room) {
          send(ws, { t: 'error', code: 'ROOM_NOT_FOUND', message: 'الغرفة غير موجودة' });
          return;
        }
      } else {
        for (const r of rooms.values()) {
          if (r.quickMatch && r.players.size < MAX_PLAYERS && r.phase === 'lobby') { room = r; break; }
        }
        if (!room) room = getOrCreateRoom(genRoomCode(), { id: pid }, 'arena', 25, true);
      }

      if (room.players.has(pid)) {
        const existing = room.players.get(pid);
        existing.ws = ws;
        existing.connected = true;
        reconnected = true;
        currentRoom = room;
        currentPlayerId = pid;
        send(ws, { t: 'room_joined', roomCode: room.code, playerId: pid, sessionToken: existing.token, team: existing.team, isHost: room.hostId === pid, reconnected: true, quickMatch: isQuick });
        broadcast(room, { t: 'player_reconnected', id: pid, name: existing.name }, pid);
        broadcast(room, buildLobbyState(room));
        if (isQuick) scheduleQuickMatchStart(room);
        return;
      }

      if (room.players.size >= MAX_PLAYERS) {
        send(ws, { t: 'error', code: 'ROOM_FULL', message: 'الغرفة ممتلئة' });
        return;
      }

      const blueCount = Array.from(room.players.values()).filter((p) => p.team === 0).length;
      const redCount = room.players.size - blueCount;
      const team = blueCount <= redCount ? 0 : 1;
      const sp = spawnPos(team, team === 0 ? blueCount : redCount);

      const player = {
        id: pid, token, name, classId, characterId, team, ready: false, connected: true, ws,
        slot: 'primary', x: sp.x, y: sp.y, z: sp.z, vx: 0, vy: 0, vz: 0, yaw: sp.yaw,
        crouch: false, prone: false, lean: 0, hp: 150, maxHp: 150, shield: 25, alive: true,
        kills: 0, deaths: 0, peerId: msg.peerId || null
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
    if (!me) return;

    if (msg.t === 'leave_room') {
      removePlayer(currentRoom, currentPlayerId, false);
      currentRoom = null;
      currentPlayerId = null;
      return;
    }

    if (msg.t === 'switch_team') {
      me.team = me.team === 0 ? 1 : 0;
      broadcast(currentRoom, buildLobbyState(currentRoom));
      return;
    }

    if (msg.t === 'set_ready') {
      me.ready = !!msg.ready;
      broadcast(currentRoom, buildLobbyState(currentRoom));
      return;
    }

    if (msg.t === 'update_room_settings' && currentRoom.hostId === me.id) {
      if (msg.mapId) currentRoom.mapId = String(msg.mapId);
      if (msg.killLimit) currentRoom.killLimit = Number(msg.killLimit) || 25;
      broadcast(currentRoom, buildLobbyState(currentRoom));
      return;
    }

    if (msg.t === 'start_match' && currentRoom.hostId === me.id) {
      let sec = 3;
      const timer = setInterval(() => {
        if (!rooms.has(currentRoom.code)) { clearInterval(timer); return; }
        if (sec > 0) {
          broadcast(currentRoom, { t: 'lobby_countdown', seconds: sec-- });
        } else {
          clearInterval(timer);
          startMatch(currentRoom);
        }
      }, 1000);
      return;
    }

    if (msg.t === 'move') {
      me.x = Number(msg.x) || 0;
      me.y = Number(msg.y) || 0;
      me.z = Number(msg.z) || 0;
      me.vx = Number(msg.vx) || 0;
      me.vy = Number(msg.vy) || 0;
      me.vz = Number(msg.vz) || 0;
      me.yaw = Number(msg.yaw) || 0;
      me.crouch = !!msg.crouch;
      me.prone = !!msg.prone;
      me.lean = Number(msg.lean) || 0;
      return;
    }

    if (msg.t === 'shoot') {
      broadcast(currentRoom, { ...msg, t: 'player_shoot', id: me.id }, me.id);
      if (msg.hitTargetId && currentRoom.players.has(msg.hitTargetId)) {
        const target = currentRoom.players.get(msg.hitTargetId);
        if (target.alive && target.team !== me.team) {
          const dmg = Math.min(150, Math.max(1, Number(msg.dmg) || 22));
          let rem = dmg;
          if (target.shield > 0) {
            const abs = Math.min(target.shield, rem);
            target.shield -= abs;
            rem -= abs;
          }
          target.hp = Math.max(0, target.hp - rem);
          broadcast(currentRoom, {
            t: 'player_hit',
            shooterId: me.id,
            targetId: target.id,
            hp: target.hp,
            shield: target.shield,
            dmg,
            headshot: !!msg.headshot,
            point: msg.point || null
          });
          if (target.hp <= 0) {
            target.alive = false;
            target.deaths += 1;
            me.kills += 1;
            currentRoom.teamScore[me.team] += 1;
            broadcast(currentRoom, {
              t: 'player_killed',
              killerId: me.id,
              killerName: me.name,
              killerKills: me.kills,
              victimId: target.id,
              victimName: target.name,
              victimDeaths: target.deaths,
              headshot: !!msg.headshot,
              icon: msg.icon || 'AR',
              weapon: msg.weapon || 'AR',
              teamScore: currentRoom.teamScore
            });
            if (currentRoom.teamScore[me.team] >= currentRoom.killLimit) {
              endMatch(currentRoom);
            } else {
              setTimeout(() => {
                if (!rooms.has(currentRoom.code) || currentRoom.phase !== 'playing') return;
                const sp = spawnPos(target.team, Math.floor(Math.random() * 5));
                target.x = sp.x; target.y = sp.y; target.z = sp.z; target.yaw = sp.yaw;
                target.hp = target.maxHp; target.shield = 25; target.alive = true;
                broadcast(currentRoom, { t: 'player_respawned', id: target.id, ...sp, hp: target.hp, shield: target.shield });
              }, 4000);
            }
          }
        }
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
    if (currentRoom && currentPlayerId) {
      removePlayer(currentRoom, currentPlayerId, currentRoom.phase === 'playing');
    }
  });
});

server.listen(PORT, () => {
  console.log(`STRIKE ARENA server listening on port ${PORT}`);
});
