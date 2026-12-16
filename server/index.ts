// Game server: WebSocket endpoint at /ws, and (after `npm run build`) serves the built client.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  DEFAULT_BOTS,
  MAX_BOTS,
  MIN_BOTS,
  TICK_RATE,
  isPrimaryId,
  parseBotList,
  parseMatchRules,
  type BotSkill,
} from '../shared/constants';
import { clamp } from '../shared/math';
import type { ClientMsg, ServerMsg } from '../shared/protocol';
import { Game, type Player } from './game';
import { parseSkill } from './bot';
import { BotBrain } from './brain';

const PORT = Number(process.env.PORT) || 3001;
const DIST = fileURLToPath(new URL('../dist', import.meta.url));
/** What Hard bots have learned. BOT_BRAIN: another file path, or "off" to keep it in memory only. */
const BRAIN_FILE = (() => {
  const raw = (process.env.BOT_BRAIN ?? '').trim();
  if (['off', '0', 'false', 'no'].includes(raw.toLowerCase())) return null;
  return raw ? path.resolve(raw) : fileURLToPath(new URL('../data/bot-brain.json', import.meta.url));
})();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.m4a': 'audio/mp4', // the recorded sounds (public/sounds/)
  '.glb': 'model/gltf-binary', // the BR-7's worn look (src/game/rifleLook.ts)
  '.webp': 'image/webp', // the soldiers' camouflage tile (src/game/soldierLook.ts)
};

/** True only for an existing regular file. Never throws (the file may vanish at any time). */
function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

const server = http.createServer((req, res) => {
  let urlPath: string;
  try {
    urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  } catch {
    res.writeHead(400).end(); // malformed %-encoding, e.g. "/%"
    return;
  }
  let file = path.join(DIST, urlPath);
  // Must stay inside dist/ – a plain prefix check would also allow e.g. "dist-old/"
  const rel = path.relative(DIST, file);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    res.writeHead(403).end();
    return;
  }
  if (!isFile(file)) file = path.join(DIST, 'index.html');
  if (!isFile(file)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('DUSTLINE game server is running.\n\nFor development open http://localhost:5173 (npm run dev).\nTo serve the game from this port, run "npm run build" first.');
    return;
  }
  const stream = fs.createReadStream(file);
  stream.on('open', () => {
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    stream.pipe(res);
  });
  stream.on('error', () => {
    // The file vanished or is locked (e.g. dist/ is being rebuilt) – fail this request only
    if (res.headersSent) res.destroy();
    else res.writeHead(503).end();
  });
});

/**
 * The bots a lobby gets when its first player doesn't choose any (e.g. joining with Play Online).
 * BOTS: off/0/false/no, on (DEFAULT_BOTS), or a number from MIN_BOTS to MAX_BOTS.
 * BOT_SKILL: easy, medium or hard ("normal" still works and means medium).
 */
function defaultBots(): BotSkill[] {
  const raw = String(process.env.BOTS ?? 'on').trim().toLowerCase();
  if (['0', 'off', 'false', 'no'].includes(raw)) return [];
  const n = Number(raw);
  const count = Number.isFinite(n) && raw !== '' ? clamp(Math.round(n), MIN_BOTS, MAX_BOTS) : DEFAULT_BOTS;
  return Array<BotSkill>(count).fill(parseSkill(process.env.BOT_SKILL));
}
const DEFAULT_BOT_LIST = defaultBots();

const brain = BotBrain.load(BRAIN_FILE);
const game = new Game(DEFAULT_BOT_LIST, brain);

// Keep what Hard bots learned in the current match when the server is stopped (Ctrl+C, or
// `tsx watch` restarting it). Finished matches are saved as they end.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    brain.save();
    process.exit(0);
  });
}
const wss = new WebSocketServer({ server, path: '/ws' });
const alive = new WeakMap<WebSocket, boolean>();

// Server-level errors (e.g. the port is taken) are fatal, but should say why.
// ws re-emits the HTTP server's errors on wss, so both need a listener.
function fatal(err: NodeJS.ErrnoException) {
  if (err.code === 'EADDRINUSE') console.error(`\n  Port ${PORT} is already in use. Stop the other server or set PORT.\n`);
  else console.error('[server] fatal error:', err);
  process.exit(1);
}
server.on('error', fatal);
wss.on('error', fatal);

wss.on('connection', (ws) => {
  let player: Player | null = null;
  alive.set(ws, true);
  ws.on('pong', () => alive.set(ws, true));
  // Without this listener a single malformed frame would crash the whole server
  ws.on('error', (err) => {
    console.warn(`[ws] dropping connection: ${err.message}`);
    ws.terminate();
  });

  ws.on('message', (data) => {
    let raw: unknown;
    try {
      raw = JSON.parse(String(data));
    } catch {
      return;
    }
    if (typeof raw !== 'object' || raw === null) return; // e.g. "null" or "42"
    const msg = raw as ClientMsg;
    try {
      if (!player) {
        if (msg.t !== 'join') return;
        player = game.addHuman(ws, String(msg.name ?? ''), parseBotList(msg.bots), parseMatchRules(msg.rules), isPrimaryId(msg.primary) ? msg.primary : null);
        if (!player) {
          const full: ServerMsg = { t: 'full', max: game.capacity };
          ws.send(JSON.stringify(full));
          ws.close();
          return;
        }
        const welcome: ServerMsg = { t: 'welcome', id: player.id, killLimit: game.killLimit };
        ws.send(JSON.stringify(welcome));
        return;
      }
      game.handleMessage(player, msg);
    } catch (err) {
      // Last line of defence: one bad message must never take every player down
      console.error('[ws] error while handling a message:', err);
    }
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
  const bots = DEFAULT_BOT_LIST.length ? `${DEFAULT_BOT_LIST.length} ${DEFAULT_BOT_LIST[0]} bots` : 'no bots';
  console.log(`\n  DUSTLINE server on port ${PORT}  (default: ${bots}; the first player can choose others)`);
  const learned = brain.matches ? `learned from ${brain.matches} finished matches` : 'no finished matches yet';
  const rel = BRAIN_FILE && path.relative(process.cwd(), BRAIN_FILE);
  const where = !BRAIN_FILE ? 'BOT_BRAIN=off, not saved' : rel && !rel.startsWith('..') ? rel : BRAIN_FILE;
  console.log(`  Hard bots: ${learned} (${where})`);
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
