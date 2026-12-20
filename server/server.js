// Multiplayer server: serves the built game (dist/) and a WebSocket at /ws for
// player positions, chat, and server-authoritative Pong matches.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createMatch, stepMatch, setTarget, packState } from '../shared/pong-sim.js';

const PORT = Number(process.env.PORT) || 8080;
const MAX_PLAYERS = 150;
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

// ---------------- static files ----------------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health') { res.end('ok'); return; }
    let file = path.join(DIST, decodeURIComponent(url.pathname));
    if (file !== DIST && !file.startsWith(DIST + path.sep)) { res.writeHead(403).end(); return; }
    const s = await stat(file).catch(() => null);
    if (!s) file = path.join(DIST, 'index.html');
    else if (s.isDirectory()) file = path.join(file, 'index.html');
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found. Run `npm run build` first, or use `npm run dev`.');
  }
});

// ---------------- players ----------------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const players = new Map(); // id -> player
const challenges = new Map(); // `${from}>${to}` -> expiry ms
const matches = new Set();
let nextId = 1;

const COLOR = /^#[0-9a-f]{6}$/i;
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
const num = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

const send = (p, msg) => { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); };
const broadcast = (msg, except) => {
  const data = JSON.stringify(msg);
  for (const p of players.values()) if (p !== except && p.ready && p.ws.readyState === 1) p.ws.send(data);
};
const publicInfo = (p) => ({ id: p.id, name: p.name, look: p.look, s: p.s, busy: p.busy });
const setBusy = (p, busy) => { p.busy = busy; broadcast({ t: 'busy', id: p.id, busy }, p); };

wss.on('connection', (ws) => {
  if (players.size >= MAX_PLAYERS) { ws.close(1013, 'Server full'); return; }
  const p = { id: nextId++, ws, name: 'Guest', look: {}, s: [0, 0, 0, 0, 0, 0], ready: false, busy: false, match: null, lastChat: 0, msgs: 0 };
  players.set(p.id, p);

  ws.on('message', (data) => {
    // Basic flood protection: at most ~60 messages per second.
    if (++p.msgs > 60) return;
    let m;
    try { m = JSON.parse(data); } catch { return; }
    handle(p, m);
  });
  ws.on('close', () => leave(p));
  ws.on('error', () => {});
});
setInterval(() => { for (const p of players.values()) p.msgs = 0; }, 1000);

function handle(p, m) {
  switch (m?.t) {
    case 'hello': {
      if (p.ready) return;
      p.name = clean(m.name, 16) || `Guest${p.id}`;
      const look = m.look || {};
      p.look = Object.fromEntries(['shirt', 'skin', 'hair'].filter((k) => COLOR.test(look[k])).map((k) => [k, look[k]]));
      p.ready = true;
      send(p, { t: 'welcome', id: p.id, players: [...players.values()].filter((o) => o !== p && o.ready).map(publicInfo) });
      broadcast({ t: 'join', p: publicInfo(p) }, p);
      break;
    }
    case 'st': {
      if (!p.ready || !Array.isArray(m.s)) return;
      const [x, y, z, ry, sp, air] = m.s;
      p.s = [num(x, -3000, 3000), num(y, 0, 100), num(z, -3000, 3000), num(ry, -100, 100), num(sp, 0, 20), air ? 1 : 0];
      p.dirty = true;
      break;
    }
    case 'chat': {
      const now = Date.now();
      if (!p.ready || now - p.lastChat < 700) return;
      const text = clean(m.text, 140);
      if (!text) return;
      p.lastChat = now;
      broadcast({ t: 'chat', id: p.id, name: p.name, text });
      break;
    }
    case 'practice': {
      if (!p.match) setBusy(p, !!m.on);
      break;
    }
    case 'challenge': {
      const o = players.get(m.to);
      if (!p.ready || !o || o === p) return;
      if (p.match) return;
      if (o.busy || o.match) { send(p, { t: 'challengeFail', reason: `${o.name} is busy right now.` }); return; }
      const key = `${p.id}>${o.id}`;
      if ((challenges.get(key) || 0) > Date.now()) return; // already pending
      challenges.set(key, Date.now() + 15000);
      send(o, { t: 'challenged', from: p.id, name: p.name });
      break;
    }
    case 'reply': {
      const o = players.get(m.from);
      const key = `${m.from}>${p.id}`;
      const valid = (challenges.get(key) || 0) > Date.now();
      challenges.delete(key);
      if (!o || !valid) return;
      if (!m.accept) { send(o, { t: 'challengeFail', reason: `${p.name} declined your Pong challenge.` }); return; }
      if (o.match || p.match) { send(p, { t: 'challengeFail', reason: 'That match is no longer available.' }); return; }
      startMatch(o, p);
      break;
    }
    case 'paddle': {
      if (p.match && Number.isFinite(m.y)) setTarget(p.match.sim, p.match.players.indexOf(p), m.y);
      break;
    }
    case 'forfeit': {
      if (p.match) endMatch(p.match, 1 - p.match.players.indexOf(p), 'forfeit');
      break;
    }
  }
}

function leave(p) {
  if (p.match) endMatch(p.match, 1 - p.match.players.indexOf(p), 'forfeit');
  players.delete(p.id);
  for (const k of challenges.keys()) if (k.startsWith(`${p.id}>`) || k.endsWith(`>${p.id}`)) challenges.delete(k);
  if (p.ready) broadcast({ t: 'leave', id: p.id });
}

// ---------------- pong matches ----------------
function startMatch(a, b) {
  const match = { players: [a, b], sim: createMatch(), tick: 0 };
  matches.add(match);
  for (const [side, p] of [a, b].entries()) {
    p.match = match;
    setBusy(p, true);
    send(p, { t: 'pongStart', side, opp: { id: match.players[1 - side].id, name: match.players[1 - side].name } });
  }
  broadcast({ t: 'chat', id: 0, name: '🏓', text: `${a.name} and ${b.name} started a Pong match!` });
}

function endMatch(match, winner, reason = 'score') {
  if (!matches.has(match)) return;
  matches.delete(match);
  const [a, b] = match.players;
  const w = match.players[winner];
  const [s0, s1] = match.sim.score;
  const text = reason === 'forfeit'
    ? `${w.name} wins by forfeit against ${match.players[1 - winner].name}.`
    : `${w.name} beat ${match.players[1 - winner].name} at Pong, ${Math.max(s0, s1)}–${Math.min(s0, s1)}.`;
  for (const p of [a, b]) {
    p.match = null;
    send(p, { t: 'pong', ...packState(match.sim) });
    send(p, { t: 'pongEnd', winner, reason, text });
    if (players.has(p.id)) setBusy(p, false);
  }
  broadcast({ t: 'chat', id: 0, name: '🏓', text }, null);
}

const TICK = 1 / 60;
setInterval(() => {
  for (const match of matches) {
    stepMatch(match.sim, TICK);
    if (++match.tick % 2 === 0) {
      const msg = JSON.stringify({ t: 'pong', ...packState(match.sim) });
      for (const p of match.players) if (p.ws.readyState === 1) p.ws.send(msg);
    }
    if (match.sim.phase === 'over') endMatch(match, match.sim.winner);
  }
}, TICK * 1000);

// Player positions, 10 times a second, only for players that moved.
setInterval(() => {
  const d = [];
  for (const p of players.values()) if (p.ready && p.dirty) { d.push([p.id, ...p.s]); p.dirty = false; }
  if (d.length) broadcast({ t: 'states', d });
}, 100);

server.listen(PORT, () => console.log(`Dartmouth Simulator server on http://localhost:${PORT} (WebSocket at /ws)`));
