const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 8080);
const MAX_PLAYERS = 10;
const MAX_MESSAGE_BYTES = 16 * 1024;
const rooms = new Map();

const server = http.createServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/health')) {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, service: 'STRIKE ARENA multiplayer relay', maxPlayersPerRoom: MAX_PLAYERS }));
    return;
  }
  res.writeHead(404); res.end('Not found');
});

const wss = new WebSocketServer({ server, maxPayload: MAX_MESSAGE_BYTES });

function send(ws, topic, payload) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ topic, payload }));
}
function remove(ws) {
  const room = ws.roomCode;
  if (!room) return;
  const members = rooms.get(room);
  if (!members) return;
  if (members.get(ws.playerId) === ws) members.delete(ws.playerId);
  if (!members.size) rooms.delete(room);
  ws.roomCode = null;
}

wss.on('connection', (ws, req) => {
  const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const room = String(u.searchParams.get('room') || '').toUpperCase();
  const id = String(u.searchParams.get('id') || '');
  if (!/^[A-Z0-9]{4,12}$/.test(room) || !/^[A-Za-z0-9_-]{3,40}$/.test(id)) {
    ws.close(1008, 'Invalid room or player id'); return;
  }
  let members = rooms.get(room);
  if (!members) { members = new Map(); rooms.set(room, members); }
  const old = members.get(id);
  if (old && old !== ws) { try { old.close(4001, 'Player reconnected'); } catch (_) {} }
  if (!old && members.size >= MAX_PLAYERS) {
    send(ws, `sa-room-${room}/full`, JSON.stringify({ t: 'full', id }));
    ws.close(1008, 'Room is full'); return;
  }
  ws.roomCode = room;
  ws.playerId = id;
  ws.lastMessages = [];
  members.set(id, ws);
  send(ws, `sa-room-${room}/server`, JSON.stringify({ t: 'server-ready', players: members.size, maxPlayers: MAX_PLAYERS }));

  ws.on('message', (raw) => {
    if (raw.length > MAX_MESSAGE_BYTES) { ws.close(1009, 'Message too large'); return; }
    const now = Date.now();
    ws.lastMessages = ws.lastMessages.filter(t => now - t < 1000);
    if (ws.lastMessages.length >= 60) return;
    ws.lastMessages.push(now);
    let packet;
    try { packet = JSON.parse(raw.toString()); } catch (_) { return; }
    if (!packet || typeof packet.topic !== 'string' || typeof packet.payload !== 'string') return;
    const prefix = `sa-room-${room}`;
    if (!packet.topic.startsWith(prefix) || packet.topic.length > 160 || packet.payload.length > MAX_MESSAGE_BYTES) return;
    const current = rooms.get(room);
    if (!current) return;
    const message = JSON.stringify({ topic: packet.topic, payload: packet.payload });
    for (const peer of current.values()) {
      if (peer.readyState === WebSocket.OPEN) peer.send(message);
    }
  });

  ws.on('close', () => remove(ws));
  ws.on('error', () => remove(ws));
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);
wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
});

server.listen(PORT, '0.0.0.0', () => console.log(`STRIKE ARENA relay listening on ${PORT}`));
process.on('SIGTERM', () => { clearInterval(heartbeat); server.close(() => process.exit(0)); });
