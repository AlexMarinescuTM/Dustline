// Game server: WebSocket endpoint at /ws, and (after `npm run build`) serves the built client.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { MAX_PLAYERS, TICK_RATE, KILL_LIMIT } from '../shared/constants';
import type { ClientMsg, ServerMsg } from '../shared/protocol';
import { Game, type Player } from './game';
import { SKILL_NAME } from './bot';

const PORT = Number(process.env.PORT) || 3001;
const BOTS = !['0', 'off', 'false', 'no'].includes(String(process.env.BOTS ?? 'on').trim().toLowerCase());
const DIST = fileURLToPath(new URL('../dist', import.meta.url));

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = path.normalize(path.join(DIST, urlPath));
  if (!file.startsWith(DIST)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  if (!fs.existsSync(file)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('DUSTLINE game server is running.\n\nFor development open http://localhost:5173 (npm run dev).\nTo serve the game from this port, run "npm run build" first.');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const game = new Game(BOTS);
const wss = new WebSocketServer({ server, path: '/ws' });
const alive = new WeakMap<WebSocket, boolean>();

wss.on('connection', (ws) => {
  let player: Player | null = null;
  alive.set(ws, true);
  ws.on('pong', () => alive.set(ws, true));

  ws.on('message', (data) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!player) {
      if (msg.t !== 'join') return;
      player = game.addHuman(ws, String(msg.name ?? ''));
      if (!player) {
        const full: ServerMsg = { t: 'full' };
        ws.send(JSON.stringify(full));
        ws.close();
        return;
      }
      const welcome: ServerMsg = { t: 'welcome', id: player.id, killLimit: KILL_LIMIT };
      ws.send(JSON.stringify(welcome));
      return;
    }
    game.handleMessage(player, msg);
  });

  ws.on('close', () => {
    if (player) game.removePlayer(player);
    player = null;
  });
});

// Drop connections that stopped answering
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.get(ws)) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    ws.ping();
  }
}, 10000);

// Fixed-rate simulation loop
let last = performance.now();
setInterval(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  game.tick(dt);
}, 1000 / TICK_RATE);

server.listen(PORT, () => {
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
  console.log(`\n  DUSTLINE server on port ${PORT}  (max ${MAX_PLAYERS} players, bots ${BOTS ? `on, ${SKILL_NAME}` : 'off'})`);
  if (process.argv.includes('--dev')) {
    console.log('  Play:  http://localhost:5173   (Vite dev server)');
    for (const ip of lan) console.log(`  LAN:   http://${ip}:5173`);
  } else if (fs.existsSync(path.join(DIST, 'index.html'))) {
    console.log(`  Play:  http://localhost:${PORT}`);
    for (const ip of lan) console.log(`  LAN:   http://${ip}:${PORT}`);
  } else {
    console.log('  No client build found – run "npm run build" first, or use "npm run dev".');
  }
  console.log('');
});
