// Everything drawn over the 3D view: labels, minimap, big map, chat, toasts, prompts.
import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const MAP_COLORS = {
  ground: '#a9bf93', grass: '#8dbb68', wood: '#5d8a49', pitch: '#6fb257', track: '#c0664e', parking: '#9a9c9f', water: '#5b8fc2',
  road: '#ffffff', service: '#e9e9e9', path: '#e8dfc8', building: '#8a5a4e', buildingNamed: '#7a3f33',
};
const MINIMAP_SCALE = 1.1; // pixels per meter

export class Hud {
  constructor(world) {
    this.world = world;
    this.labelsEl = $('labels');
    this.labelPool = [];
    this.raster = this._rasterize();
    this.minimap = $('minimap').getContext('2d');
    this.chatLog = $('chat-log');
    this._v = new THREE.Vector3();
  }

  // Pre-draw the whole map once (1 px = 1 m); minimap and big map sample from it.
  _rasterize() {
    const { bounds: B, areas, roads, streams, buildings } = this.world.map;
    const c = document.createElement('canvas');
    c.width = Math.ceil(B.maxX - B.minX);
    c.height = Math.ceil(B.maxZ - B.minZ);
    const g = c.getContext('2d');
    g.translate(-B.minX, -B.minZ);
    g.fillStyle = MAP_COLORS.ground;
    g.fillRect(B.minX, B.minZ, c.width, c.height);
    const poly = (p) => {
      g.beginPath();
      for (const ring of [p.pts, ...(p.holes || [])]) {
        ring.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
        g.closePath();
      }
      g.fill('evenodd');
    };
    for (const a of areas) { g.fillStyle = MAP_COLORS[a.t]; poly(a); }
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = MAP_COLORS.water;
    for (const s of streams) { g.lineWidth = s.w; line(g, s.pts); }
    for (const t of ['service', 'road', 'path']) {
      g.strokeStyle = MAP_COLORS[t];
      for (const r of roads) if (r.t === t) { g.lineWidth = t === 'path' ? Math.max(2, r.w) : r.w + 2; line(g, r.pts); }
    }
    for (const b of buildings) { g.fillStyle = b.n ? MAP_COLORS.buildingNamed : MAP_COLORS.building; poly(b); }
    return c;
  }

  setLocation(text) {
    if (text !== this._loc) { $('location').textContent = text; this._loc = text; }
  }

  setStatus(kind, text) {
    const s = $('status');
    s.className = kind;
    s.querySelector('.status-text').textContent = text;
  }

  // Floating names over nearby buildings, shops and other players.
  updateLabels(camera, me, remotes) {
    const W = window.innerWidth, H = window.innerHeight;
    const items = [];
    const near = (x, z, r) => (x - me.x) ** 2 + (z - me.z) ** 2 < r * r;
    for (const p of this.world.places) {
      if (p.area || !near(p.x, p.z, 110)) continue;
      items.push({ text: p.n, x: p.x, y: (p.h || 10) + 2.5, z: p.z, cls: 'label', d: Math.hypot(p.x - me.x, p.z - me.z) });
    }
    for (const p of this.world.pois) {
      if (!near(p.x, p.z, 45)) continue;
      items.push({ text: poiIcon(p.t) + ' ' + p.n, x: p.x, y: 4.5, z: p.z, cls: 'label poi', d: Math.hypot(p.x - me.x, p.z - me.z) });
    }
    items.sort((a, b) => a.d - b.d);
    const shown = items.slice(0, 9);
    for (const r of remotes) {
      if (!near(r.pos.x, r.pos.z, 80)) continue;
      shown.push({ text: r.name, x: r.pos.x, y: r.pos.y + 2.35, z: r.pos.z, cls: 'label player' + (r.busy ? ' busy' : ''), d: 0, bubble: r.bubble });
    }

    let used = 0;
    const take = () => {
      let e = this.labelPool[used++];
      if (!e) { e = el('div'); this.labelsEl.appendChild(e); this.labelPool.push(e); }
      return e;
    };
    for (const it of shown) {
      this._v.set(it.x, it.y, it.z).project(camera);
      if (this._v.z > 1 || this._v.x < -1.1 || this._v.x > 1.1 || this._v.y < -1.1 || this._v.y > 1.1) continue;
      const sx = ((this._v.x + 1) / 2) * W, sy = ((1 - this._v.y) / 2) * H;
      const e = take();
      e.className = it.cls;
      e.textContent = it.text;
      e.style.left = sx + 'px';
      e.style.top = sy + 'px';
      e.style.opacity = it.cls.includes('player') ? 1 : Math.max(0.25, 1 - it.d / 120);
      e.hidden = false;
      if (it.bubble) {
        const b = take();
        b.className = 'bubble';
        b.textContent = it.bubble;
        b.style.left = sx + 'px';
        b.style.top = sy - 28 + 'px';
        b.style.opacity = 1;
        b.hidden = false;
      }
    }
    for (let i = used; i < this.labelPool.length; i++) this.labelPool[i].hidden = true;
  }

  drawMinimap(player, remotes) {
    const g = this.minimap, S = 200, B = this.world.map.bounds;
    g.save();
    g.clearRect(0, 0, S, S);
    g.beginPath();
    g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = MAP_COLORS.ground;
    g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    g.rotate(player.camYaw); // camera-forward is "up"
    g.scale(MINIMAP_SCALE, MINIMAP_SCALE);
    g.translate(-player.pos.x, -player.pos.z);
    g.drawImage(this.raster, B.minX, B.minZ);
    for (const r of remotes) {
      g.fillStyle = r.busy ? '#f2a900' : '#ffffff';
      g.strokeStyle = '#00693e';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(r.pos.x, r.pos.z, 4, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.translate(player.pos.x, player.pos.z);
    g.rotate(Math.PI - player.facing);
    arrow(g, 7);
    g.restore();
    // north marker
    const a = player.camYaw;
    g.fillStyle = '#fff';
    g.font = 'bold 13px system-ui';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('N', S / 2 - Math.sin(-a) * 86, S / 2 - Math.cos(-a) * 86);
  }

  // Full-screen map; click to fast-travel.
  openBigMap(player, remotes, onPick) {
    const wrap = $('bigmap');
    const c = wrap.querySelector('canvas');
    const B = this.world.map.bounds;
    const scale = Math.min((window.innerWidth * 0.94) / this.raster.width, (window.innerHeight * 0.88) / this.raster.height);
    c.width = Math.round(this.raster.width * scale);
    c.height = Math.round(this.raster.height * scale);
    const g = c.getContext('2d');
    g.drawImage(this.raster, 0, 0, c.width, c.height);
    const toPx = (x, z) => [(x - B.minX) * scale, (z - B.minZ) * scale];
    g.font = '600 12px system-ui';
    g.textAlign = 'center';
    const KEY = ['Baker Library', 'Dartmouth Hall', 'Hanover Inn Dartmouth', 'Hopkins Center for the Arts', 'Collis Student Center',
      'Thompson Arena', 'Alumni Gymnasium', 'Rollins Chapel', 'Class of 1953 Commons', 'Occom Pond', 'Connecticut River', 'Memorial Field',
      'Tuck Hall', 'Dartmouth Green', 'Kemeny Hall', 'Hanover High School', 'Ledyard Canoe Club', 'Howe Library', 'Hanover Town Hall', 'Thayer Drive'];
    for (const p of this.world.places) {
      if (!KEY.includes(p.n)) continue;
      const [x, y] = toPx(p.x, p.z);
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.6)';
      g.strokeText(p.n, x, y);
      g.fillStyle = '#fff';
      g.fillText(p.n, x, y);
    }
    for (const r of remotes) {
      const [x, y] = toPx(r.pos.x, r.pos.z);
      g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill();
    }
    const [px, py] = toPx(player.pos.x, player.pos.z);
    g.save(); g.translate(px, py); g.rotate(Math.PI - player.facing); arrow(g, 9); g.restore();

    c.onclick = (e) => {
      const r = c.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * c.width / scale + B.minX;
      const z = ((e.clientY - r.top) / r.height) * c.height / scale + B.minZ;
      onPick(x, z);
    };
    wrap.hidden = false;
  }
  closeBigMap() { $('bigmap').hidden = true; }
  get bigMapOpen() { return !$('bigmap').hidden; }

  chat(name, text, sys = false) {
    const line = el('div');
    if (sys) { line.className = 'sys'; line.textContent = text; }
    else { line.append(el('b', null, name + ': '), document.createTextNode(text)); }
    this.chatLog.appendChild(line);
    while (this.chatLog.children.length > 8) this.chatLog.firstChild.remove();
    setTimeout(() => { line.style.opacity = '0'; }, 14000);
    setTimeout(() => line.remove(), 15500);
  }

  // Returns a function that dismisses the toast.
  toast(text, buttons = [], ms = 4000) {
    const t = el('div', 'toast');
    t.appendChild(el('span', null, text));
    for (const [label, fn, primary] of buttons) {
      const b = el('button', primary ? 'primary' : '', label);
      b.onclick = () => { fn(); close(); };
      t.appendChild(b);
    }
    $('toasts').appendChild(t);
    const close = () => t.remove();
    if (ms) setTimeout(close, ms);
    return close;
  }

  prompt(parts) {
    const p = $('prompt');
    if (!parts) { p.hidden = true; this._prompt = null; return; }
    const key = parts.join('|');
    if (key === this._prompt) return;
    this._prompt = key;
    p.replaceChildren(el('kbd', null, parts[0]), document.createTextNode(' ' + parts[1]));
    p.hidden = false;
  }

  showPlayers(show, me, remotes) {
    const box = $('players');
    box.hidden = !show;
    if (!show) return;
    const ul = el('ul');
    ul.appendChild(el('li', null, `${me} (you)`));
    for (const r of remotes) ul.appendChild(el('li', null, `${r.name} — ${r.busy ? 'playing Pong 🏓' : this.world.describe(r.pos.x, r.pos.z)}`));
    box.replaceChildren(el('h3', null, `Online (${remotes.length + 1})`), ul);
  }
}

function line(g, pts) {
  g.beginPath();
  pts.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
  g.stroke();
}

function arrow(g, s) {
  g.fillStyle = '#00693e';
  g.strokeStyle = '#fff';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, -s);
  g.lineTo(s * 0.75, s * 0.8);
  g.lineTo(0, s * 0.35);
  g.lineTo(-s * 0.75, s * 0.8);
  g.closePath();
  g.fill();
  g.stroke();
}

function poiIcon(t) {
  return { cafe: '☕', restaurant: '🍽', fast_food: '🍔', bar: '🍺', pub: '🍺', ice_cream: '🍦', library: '📚' }[t] || '🛍';
}
