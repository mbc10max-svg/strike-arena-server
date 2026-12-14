# STRIKE ARENA — Multiplayer relay (5v5)

This Node.js WebSocket relay routes room messages between up to 10 browser clients (5 vs 5). It does not run the 3D simulation; the current game clients exchange player state and hit events through this relay.

## Run locally

1. Install Node.js 18 or newer.
2. In this folder run `npm install`.
3. Run `npm start`.
4. The health check is `http://localhost:8080/health`.
5. In the game choose Internet, enter `ws://localhost:8080` (for local testing), choose Host, and connect. Friends on other computers need a publicly deployed `wss://` URL.

## Deploy on Render

Create a new **Web Service** from this folder/repository. Set Build Command to `npm install` and Start Command to `npm start`. Render provides `PORT` automatically. After deployment, copy the service URL as `wss://YOUR-SERVICE.onrender.com` into the game’s **Game server URL** field. All players must use the same server URL and room code.

## Important limitations

This is a relay prototype, not an authoritative anti-cheat game server. The room code is the access key; do not use private or sensitive information as a room code. Production release should add authenticated room ownership, server-authoritative movement/combat/scoring, persistence, abuse protection, and load testing.
