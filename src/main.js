import * as THREE from 'three';
import { World } from './world.js';
import { Player } from './player.js';
import { makeAvatar, SHIRTS, SKINS, HAIRS } from './avatar.js';
import { Hud } from './hud.js';
import { Net } from './net.js';
import { PongUI } from './pong.js';

const $ = (id) => document.getElementById(id);

// ---------------- renderer & scene ----------------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const FOG = new THREE.Color('#d3e3ee');
scene.fog = new THREE.Fog(FOG, 260, 1500);
scene.background = FOG;
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 3500);

// Sky dome with a simple vertical gradient.
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(3000, 24, 12),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#5d9bd6') }, bottom: { value: FOG } },
    vertexShader: 'varying float h; void main(){ h = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying float h; void main(){ gl_FragColor = vec4(mix(bottom, top, smoothstep(0.0, 0.45, h)), 1.0); }',
  }),
);
sky.renderOrder = -100;
scene.add(sky);

scene.add(new THREE.HemisphereLight('#e4f0ff', '#6f7f5c', 1.7));
const sun = new THREE.DirectionalLight('#fff3e0', 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 10, far: 400 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.4;
scene.add(sun, sun.target);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------- start screen ----------------
const saved = JSON.parse(localStorage.getItem('dsim-profile') || '{}');
const look = { shirt: saved.shirt || SHIRTS[0], skin: saved.skin || SKINS[0], hair: saved.hair || HAIRS[0] };
const nameInput = $('name-input');
nameInput.value = saved.name || '';

function swatches(id, colors, key) {
  const box = $(id);
  for (const c of colors) {
    const b = document.createElement('button');
    b.className = 'swatch' + (look[key] === c ? ' on' : '');
    b.style.background = c;
    b.title = c;
    b.onclick = () => {
      look[key] = c;
      box.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('on', s === b));
    };
    box.appendChild(b);
  }
}
swatches('shirt-swatches', SHIRTS, 'shirt');
swatches('skin-swatches', SKINS, 'skin');
swatches('hair-swatches', HAIRS, 'hair');

const map = await (await fetch('/map.json')).json();
const world = new World(map);
scene.add(world.group);
// Show the campus behind the start screen.
camera.position.set(world.spawn.x + 120, 90, world.spawn.z + 160);
camera.lookAt(world.spawn.x, 10, world.spawn.z - 60);
renderer.render(scene, camera);

const playBtn = $('play-btn');
playBtn.disabled = false;
playBtn.textContent = 'Play';
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') playBtn.click(); });
await new Promise((resolve) => { playBtn.onclick = resolve; });

const myName = (nameInput.value.trim() || 'Guest' + Math.floor(Math.random() * 900 + 100)).slice(0, 16);
localStorage.setItem('dsim-profile', JSON.stringify({ name: myName, ...look }));
$('start').hidden = true;
$('hud').hidden = false;

// ---------------- game state ----------------
const player = new Player(world, camera, look);
scene.add(player.avatar.root);
const hud = new Hud(world);
const net = new Net();
const remotes = new Map(); // id -> remote player
let pendingChallenge = null; // { from, name, close }

const pong = new PongUI({
  onInput: (y) => net.send({ t: 'paddle', y: Math.round(y) }),
  onForfeit: () => net.send({ t: 'forfeit' }),
  onClose: () => {},
});

hud.chat('', `Welcome to Hanover, ${myName}! Press H for controls.`, true);

// ---------------- input ----------------
const keys = new Set();
const typing = () => document.activeElement === $('chat-input') || document.activeElement === nameInput;
window.addEventListener('keydown', (e) => {
  if (typing() || pong.active) return;
  keys.add(e.code);
  if (e.code === 'Tab') { e.preventDefault(); hud.showPlayers(true, myName, [...remotes.values()]); }
  if (e.repeat) return;
  switch (e.code) {
    case 'Enter': openChat(); e.preventDefault(); break;
    case 'KeyH': $('help').hidden = !$('help').hidden; break;
    case 'KeyM': toggleMap(); break;
    case 'Escape': if (hud.bigMapOpen) hud.closeBigMap(); break;
    case 'KeyF': challengeNearest(); break;
    case 'KeyP': startPractice(); break;
    case 'KeyY': if (pendingChallenge) answerChallenge(true); break;
    case 'KeyN': if (pendingChallenge) answerChallenge(false); break;
  }
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  if (e.code === 'Tab') hud.showPlayers(false);
});
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('click', () => {
  if (!pong.active && !hud.bigMapOpen) canvas.requestPointerLock?.();
});
let dragging = false;
canvas.addEventListener('pointerdown', () => { dragging = true; });
window.addEventListener('pointerup', () => { dragging = false; });
window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas || dragging) player.look(e.movementX, e.movementY);
});
canvas.addEventListener('wheel', (e) => { player.zoom(e.deltaY); e.preventDefault(); }, { passive: false });

function inputState() {
  const k = (...codes) => codes.some((c) => keys.has(c));
  return {
    forward: k('KeyW', 'ArrowUp'), back: k('KeyS', 'ArrowDown'), left: k('KeyA', 'ArrowLeft'), right: k('KeyD', 'ArrowRight'),
    sprint: k('ShiftLeft', 'ShiftRight'), jump: k('Space'),
  };
}
const NO_INPUT = {};

// ---------------- chat ----------------
const chatInput = $('chat-input');
function openChat() {
  document.exitPointerLock?.();
  keys.clear();
  chatInput.hidden = false;
  chatInput.focus();
}
chatInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    const text = chatInput.value.trim();
    if (text) {
      if (net.connected) net.send({ t: 'chat', text });
      else hud.chat(myName, text);
      showBubble(null, text);
    }
    chatInput.value = '';
    chatInput.hidden = true;
    chatInput.blur();
  } else if (e.key === 'Escape') {
    chatInput.value = '';
    chatInput.hidden = true;
    chatInput.blur();
  }
});
let myBubble = null;
function showBubble(id, text) {
  const until = performance.now() + 6000;
  if (id == null || id === net.id) myBubble = { text, until };
  else { const r = remotes.get(id); if (r) { r.bubble = text; r.bubbleUntil = until; } }
}

// ---------------- map / fast travel ----------------
function toggleMap() {
  if (hud.bigMapOpen) { hud.closeBigMap(); return; }
  document.exitPointerLock?.();
  hud.openBigMap(player, [...remotes.values()], (x, z) => {
    const spot = findOpenSpot(x, z);
    player.teleport(spot.x, spot.z);
    hud.closeBigMap();
  });
}
$('bigmap').addEventListener('click', (e) => { if (e.target.id === 'bigmap') hud.closeBigMap(); });
function findOpenSpot(x, z) {
  for (let r = 0; r < 80; r += 2) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!world.solidAt(px, pz, 0.8)) return { x: px, z: pz };
      if (r === 0) break;
    }
  }
  return world.spawn;
}

// ---------------- multiplayer ----------------
function addRemote(p) {
  if (p.id === net.id || remotes.has(p.id)) return;
  const avatar = makeAvatar(p.look);
  const [x, y, z, ry] = p.s || [world.spawn.x, 0, world.spawn.z, 0];
  const r = {
    id: p.id, name: p.name, avatar, busy: !!p.busy,
    pos: new THREE.Vector3(x, y, z), target: new THREE.Vector3(x, y, z), ry, targetRy: ry, sp: 0, air: false,
    bubble: null, bubbleUntil: 0,
  };
  avatar.root.position.copy(r.pos);
  scene.add(avatar.root);
  remotes.set(p.id, r);
}
function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.avatar.root);
  r.avatar.dispose();
  remotes.delete(id);
}

net.on('status', ({ connected }) => {
  if (connected) hud.setStatus('online', 'Online');
  else {
    hud.setStatus('offline', 'Offline: solo mode');
    for (const id of [...remotes.keys()]) removeRemote(id);
  }
});
net.on('welcome', (m) => {
  for (const id of [...remotes.keys()]) removeRemote(id);
  for (const p of m.players) addRemote(p);
  const n = m.players.length;
  hud.setStatus('online', `Online · ${n + 1} here`);
});
net.on('join', (m) => {
  addRemote(m.p);
  hud.chat('', `${m.p.name} arrived in Hanover.`, true);
  hud.setStatus('online', `Online · ${remotes.size + 1} here`);
});
net.on('leave', (m) => {
  const r = remotes.get(m.id);
  if (r) hud.chat('', `${r.name} left.`, true);
  removeRemote(m.id);
  hud.setStatus('online', `Online · ${remotes.size + 1} here`);
});
net.on('states', (m) => {
  for (const [id, x, y, z, ry, sp, air] of m.d) {
    const r = remotes.get(id);
    if (!r) continue;
    r.target.set(x, y, z);
    r.targetRy = ry;
    r.sp = sp;
    r.air = !!air;
  }
});
net.on('chat', (m) => {
  hud.chat(m.name, m.text);
  showBubble(m.id, m.text);
});
net.on('busy', (m) => { const r = remotes.get(m.id); if (r) r.busy = m.busy; });

// --- Pong challenges ---
function nearestChallengeable() {
  let best = null, bestD = 6;
  for (const r of remotes.values()) {
    if (r.busy) continue;
    const d = Math.hypot(r.pos.x - player.pos.x, r.pos.z - player.pos.z);
    if (d < bestD) { bestD = d; best = r; }
  }
  return best;
}
function challengeNearest() {
  const r = nearestChallengeable();
  if (!r) { hud.toast(net.connected ? 'Walk up to another player to challenge them (or press P to practice).' : 'You are offline. Press P to practice against the CPU.'); return; }
  net.send({ t: 'challenge', to: r.id });
  hud.toast(`Challenge sent to ${r.name}…`);
}
function answerChallenge(accept) {
  if (!pendingChallenge) return;
  net.send({ t: 'reply', from: pendingChallenge.from, accept });
  pendingChallenge.close();
  pendingChallenge = null;
}
net.on('challenged', (m) => {
  pendingChallenge?.close();
  const close = hud.toast(`🏓 ${m.name} challenges you to Pong!  (Y / N)`, [
    ['Accept', () => answerChallenge(true), true],
    ['Decline', () => answerChallenge(false)],
  ], 15000);
  pendingChallenge = { from: m.from, name: m.name, close };
  setTimeout(() => { if (pendingChallenge?.from === m.from) pendingChallenge = null; }, 15000);
});
net.on('challengeFail', (m) => hud.toast(m.reason));
net.on('pongStart', (m) => {
  pendingChallenge?.close();
  pendingChallenge = null;
  document.exitPointerLock?.();
  keys.clear();
  hud.closeBigMap();
  pong.startOnline(m.side, myName, m.opp.name);
});
net.on('pong', (m) => pong.applyServerState(m));
net.on('pongEnd', (m) => {
  const won = m.winner === pong.side;
  const why = m.reason === 'forfeit' ? (won ? ' (opponent left)' : ' (you left)') : '';
  if (pong.active) pong.showResult((won ? 'You win! 🎉' : 'You lost. Rematch?') + why);
});

function startPractice() {
  document.exitPointerLock?.();
  keys.clear();
  pong.startCPU(myName);
  net.send({ t: 'practice', on: true });
}
pong.onClose = () => { if (pong.mode === 'cpu') net.send({ t: 'practice', on: false }); };

net.connect({ name: myName, look });
hud.setStatus('', 'Connecting…');

// ---------------- main loop ----------------
const clock = new THREE.Clock();
let sendTimer = 0, lastSent = '', heartbeat = 0, locTimer = 0;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();

  player.update(dt, pong.active || hud.bigMapOpen ? NO_INPUT : inputState());

  for (const r of remotes.values()) {
    const k = 1 - Math.exp(-dt * 12);
    const moved = r.pos.distanceTo(r.target);
    if (moved > 30) r.pos.copy(r.target); // teleported
    else r.pos.lerp(r.target, k);
    let d = r.targetRy - r.ry;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    r.ry += d * k;
    r.avatar.root.position.copy(r.pos);
    r.avatar.root.rotation.y = r.ry;
    r.avatar.animate(dt, r.busy ? 0 : r.sp, r.air);
    if (r.bubble && now > r.bubbleUntil) r.bubble = null;
  }

  // Network: send our state 10x a second when it changes (and a 1 s heartbeat).
  sendTimer -= dt;
  heartbeat -= dt;
  if (net.connected && sendTimer <= 0) {
    sendTimer = 0.1;
    const s = player.state;
    const pkt = [s.x, s.y, s.z, s.ry, s.sp, s.air ? 1 : 0].map((v) => Math.round(v * 100) / 100);
    const key = pkt.join(',');
    if (key !== lastSent || heartbeat <= 0) {
      net.send({ t: 'st', s: pkt });
      lastSent = key;
      heartbeat = 1;
    }
  }

  // Sun + shadows follow the player.
  sun.position.set(player.pos.x + 70, 140, player.pos.z + 50);
  sun.target.position.set(player.pos.x, 0, player.pos.z);
  sky.position.copy(camera.position);

  locTimer -= dt;
  if (locTimer <= 0) { hud.setLocation('📍 ' + world.describe(player.pos.x, player.pos.z)); locTimer = 0.4; }

  const all = [...remotes.values()];
  const labelsFor = myBubble && now < myBubble.until
    ? [...all, { name: myName, pos: player.pos, bubble: myBubble.text }]
    : all;
  hud.updateLabels(camera, player.pos, labelsFor);
  hud.drawMinimap(player, all);

  if (!pong.active) {
    const near = net.connected ? nearestChallengeable() : null;
    hud.prompt(near ? ['F', `Challenge ${near.name} to Pong`] : null);
  } else hud.prompt(null);

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Handy for debugging in the console.
window.dsim = { world, player, remotes, net };
