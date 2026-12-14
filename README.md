# STRIKE ARENA — Authoritative 5v5 Online Multiplayer

Authoritative Node.js WebSocket server and browser client for **STRIKE ARENA** (10 players, 5v5 BLUE vs RED).

## Features

* **Authoritative Server (`server.js`)**:

  * Room creation and joining via room codes (up to 10 players, balanced 5v5 BLUE vs RED).

  * Ready system, 3-second countdown, and automatic start when 10/10 players join or all players ready up (or host manual start).

  * Session token reconnection support (45-second grace window mid-match).

  * Server-side movement bounds/speed sanity validation, fire-rate & magazine ammo validation, geometric ray-to-player hit validation, authoritative damage/kills/respawns, kill feed, match timer, and team scores.

  * Serves `strike_arena-pc.html` at `/` and health status at `/health`.

* **Client (`strike_arena-pc.html`)**:

  * Direct WebSocket integration with `wss://strike-arena-server-hj8f.onrender.com` (HTTPS/WSS ready).

  * Clear connection states: `Connecting`, `Connected`, `Disconnected`, `Reconnecting`.

  * Real-time 20 Hz movement, rotation, crouch, weapon selection, reload, shooting, hitmarkers, kill feed, scoreboard, and end-match results.

## Run locally

1. Install Node.js 18 or newer.

2. Run `npm install`.

3. Run `npm start`.

4. Open `http://localhost:8080` in your browser (for local testing, change the WebSocket server field in the Online modal to `ws://localhost:8080`).

## Deploy on Render

1. Push the updated files to your GitHub repository (`mbc10max-svg/strike-arena-server`).

2. Render will build (`npm install`) and start (`npm start`) the service at `https://strike-arena-server-hj8f.onrender.com`.

3. Open `https://strike-arena-server-hj8f.onrender.com` in up to 10 browsers — the default WebSocket endpoint is already set to `wss://strike-arena-server-hj8f.onrender.com`.