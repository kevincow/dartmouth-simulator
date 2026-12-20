// Builds the 3D world from public/map.json and exposes collision / lookup helpers.
import * as THREE from 'three';
import { Grid, bbox, signedArea, pointInPoly, closestOnPoly, closestOnSeg, centroid, rng, hashStr } from './geo.js';

const AREA_COLORS = {
  grass: '#7fae5a', wood: '#557f43', pitch: '#62a54b', track: '#b35a43', parking: '#7d8084', water: '#4c80b3',
};
const ROAD_COLORS = { service: '#686d73', road: '#50555b', path: '#cdc6b5' };
const GROUND_COLOR = '#9db487';

// Buildings that are white / cream in real life.
const WHITE = new Set([
  'Dartmouth Hall', 'Wentworth Hall', 'Thornton Hall', 'The Church of Christ at Dartmouth College', 'Webster Cottage',
  'Shattuck Observatory', 'President\'s House', 'Saint Thomas Episcopal Church', 'Hanover Town Hall',
  'Dartmouth Outing Club House', 'Blunt Alumni Center', 'Sherman House', 'Choate House', 'Edgerton House',
]);
const MODERN = new Set([
  'Class of 1978 Life Sciences Center', 'Kemeny Hall', 'Haldeman Center', 'Black Family Visual Arts Center', 'Berry Library',
  'Fairchild Physical Sciences Center', 'Moore Psychology Building', 'Burke Laboratory', 'MacLean Engineering Sciences Center',
  'Achtmeyer Hall', 'Raether Hall', 'Hopkins Center for the Arts', 'Thompson Arena', 'Leverone Field House', 'Berry Sports Center',
  'Hanover Public Parking Garage', 'Alexis Boss Tennis Center', 'Sudikoff Hall', 'Class of 1953 Commons',
]);
const STONE = new Set(['Rollins Chapel', 'Wilson Hall', 'Rauner Hall']);
const BRICKS = ['#9a4b3b', '#8c4436', '#a3553f', '#94503f', '#7f3f33'];
const HOUSES = ['#ece8de', '#e3dccb', '#d9d2bf', '#c8cfd4', '#e8e0c4', '#b7c1c6', '#d4c3a6'];
const MODERN_COLORS = ['#b9bcbf', '#a8adb1', '#c9c4ba'];

function buildingColor(b, i) {
  const r = rng(hashStr(b.n || '') + i)();
  if (b.n && WHITE.has(b.n)) return ['#f1eee6', '#4b5158'];
  if (b.n && MODERN.has(b.n)) return [MODERN_COLORS[Math.floor(r * MODERN_COLORS.length)], '#5d6268'];
  if (b.n && STONE.has(b.n)) return ['#8d7a64', '#4b4f55'];
  const house = !b.n || b.k === 'house' || b.k === 'detached' || b.k === 'residential';
  if (house && (!b.n || b.h < 10)) return [HOUSES[Math.floor(r * HOUSES.length)], '#565b62'];
  if (b.k === 'garage' || b.k === 'shed' || b.k === 'service') return ['#9ea3a6', '#55595e'];
  return [BRICKS[Math.floor(r * BRICKS.length)], '#474c53'];
}

function windowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  // Window with a light frame and a darker pane (v is flipped in canvas space).
  g.fillStyle = '#f4f4f4';
  g.fillRect(34, 22, 60, 74);
  g.fillStyle = '#34414d';
  g.fillRect(40, 28, 48, 62);
  g.fillStyle = '#4c6072';
  g.fillRect(40, 28, 48, 24);
  g.fillStyle = '#f4f4f4';
  g.fillRect(62, 28, 4, 62);
  g.fillRect(40, 56, 48, 4);
  // sill
  g.fillStyle = '#dcdcdc';
  g.fillRect(30, 96, 68, 6);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------- flat polygon geometry (areas) ----------
// Adds a ground triangle, ordered so it faces the sky.
function upTri(buf, a, b, c) {
  const P = buf.pos;
  const ax = P[a * 3], az = P[a * 3 + 2];
  const cross = (P[b * 3] - ax) * (P[c * 3 + 2] - az) - (P[b * 3 + 2] - az) * (P[c * 3] - ax);
  if (cross > 0) buf.idx.push(a, c, b);
  else buf.idx.push(a, b, c);
}

function addFlatPoly(buf, poly, color, y = 0) {
  const contour = poly.pts.map((p) => new THREE.Vector2(p[0], p[1]));
  const holes = (poly.holes || []).map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(contour, holes); } catch { return; }
  const all = contour.concat(...holes);
  const base = buf.pos.length / 3;
  const c = new THREE.Color(color);
  for (const v of all) { buf.pos.push(v.x, y, v.y); buf.col.push(c.r, c.g, c.b); buf.nrm.push(0, 1, 0); }
  for (const t of tris) upTri(buf, base + t[0], base + t[1], base + t[2]);
}

// Polyline ribbon with round joints.
function addRibbon(buf, pts, width, color, y = 0) {
  const c = new THREE.Color(color);
  const hw = width / 2;
  const push = (x, z) => { buf.pos.push(x, y, z); buf.col.push(c.r, c.g, c.b); buf.nrm.push(0, 1, 0); return buf.pos.length / 3 - 1; };
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const nx = (-dz / len) * hw, nz = (dx / len) * hw;
    const a = push(ax + nx, az + nz), b = push(ax - nx, az - nz), cc = push(bx - nx, bz - nz), d = push(bx + nx, bz + nz);
    upTri(buf, a, b, cc);
    upTri(buf, a, cc, d);
  }
  if (width < 1.5) return;
  const seg = width > 5 ? 10 : 6;
  for (const [x, z] of pts) {
    const center = push(x, z);
    let prev = push(x + hw, z);
    for (let k = 1; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const cur = push(x + Math.cos(a) * hw, z + Math.sin(a) * hw);
      upTri(buf, center, prev, cur);
      prev = cur;
    }
  }
}

function meshFromBuf(buf, material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
  if (buf.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
  g.setIndex(buf.idx);
  return new THREE.Mesh(g, material);
}
const newBuf = (uv) => ({ pos: [], nrm: [], col: [], idx: [], ...(uv ? { uv: [] } : {}) });

// ---------- buildings ----------
function addBuilding(walls, roofs, b, wallColor, roofColor) {
  const wc = new THREE.Color(wallColor), rc = new THREE.Color(roofColor);
  const h = b.h;
  const rings = [b.pts, ...(b.holes || [])];
  for (let ri = 0; ri < rings.length; ri++) {
    const ring = rings[ri];
    // Outer ring CCW (area > 0), holes CW, so (dz, -dx) always points out of the solid.
    const area = signedArea(ring);
    const r = (ri === 0) === (area > 0) ? ring : ring.slice().reverse();
    let u = 0;
    for (let i = 0; i < r.length; i++) {
      const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length];
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const nx = dz / len, nz = -dx / len;
      const base = walls.pos.length / 3;
      const u0 = u / 3.6, u1 = (u + len) / 3.6, v1 = h / 3.5;
      walls.pos.push(ax, 0, az, ax, h, az, bx, 0, bz, bx, h, bz);
      for (let k = 0; k < 4; k++) { walls.nrm.push(nx, 0, nz); walls.col.push(wc.r, wc.g, wc.b); }
      walls.uv.push(u0, 0, u0, v1, u1, 0, u1, v1);
      walls.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      u += len;
    }
  }
  // Flat roof.
  const contour = b.pts.map((p) => new THREE.Vector2(p[0], p[1]));
  const holes = (b.holes || []).map((hh) => hh.map((p) => new THREE.Vector2(p[0], p[1])));
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(contour, holes); } catch { return; }
  const all = contour.concat(...holes);
  const base = roofs.pos.length / 3;
  for (const v of all) { roofs.pos.push(v.x, h, v.y); roofs.nrm.push(0, 1, 0); roofs.col.push(rc.r, rc.g, rc.b); }
  for (const t of tris) {
    const [a, bb, c] = t;
    const A = all[a], B = all[bb], C = all[c];
    const cross = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
    // Positive cross in (x,z) faces down; flip so the roof faces the sky.
    if (cross > 0) roofs.idx.push(base + a, base + c, base + bb);
    else roofs.idx.push(base + a, base + bb, base + c);
  }
}

// Baker Library's bell tower: the campus landmark you can see from everywhere.
function bakerTower(x, z, baseY) {
  const g = new THREE.Group();
  const brick = new THREE.MeshLambertMaterial({ color: '#9a4b3b' });
  const white = new THREE.MeshLambertMaterial({ color: '#f3f0e8' });
  const dark = new THREE.MeshLambertMaterial({ color: '#2f3a44' });
  const gold = new THREE.MeshLambertMaterial({ color: '#d8b04a' });
  const add = (geo, mat, y) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = true; g.add(m); return m; };
  add(new THREE.BoxGeometry(10, 12, 10), brick, baseY + 6);
  add(new THREE.BoxGeometry(10.6, 0.8, 10.6), white, baseY + 12.2);
  add(new THREE.BoxGeometry(8, 7, 8), white, baseY + 16);
  // clock faces
  for (let i = 0; i < 4; i++) {
    const face = new THREE.Mesh(new THREE.CircleGeometry(1.6, 24), new THREE.MeshLambertMaterial({ color: '#fbfaf5' }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 1.85, 24), dark);
    const a = (i * Math.PI) / 2;
    for (const m of [face, ring]) {
      m.position.set(Math.sin(a) * 4.02, baseY + 16.5, Math.cos(a) * 4.02);
      m.rotation.y = a;
      g.add(m);
    }
  }
  add(new THREE.BoxGeometry(8.6, 0.6, 8.6), white, baseY + 19.8);
  add(new THREE.CylinderGeometry(3, 3.2, 6, 8), white, baseY + 23);
  // belfry openings
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const o = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.4, 0.3), dark);
    o.position.set(Math.sin(a) * 2.95, baseY + 23, Math.cos(a) * 2.95);
    o.rotation.y = a;
    g.add(o);
  }
  add(new THREE.CylinderGeometry(3.4, 3.4, 0.5, 8), white, baseY + 26.2);
  add(new THREE.CylinderGeometry(2.2, 2.4, 3.5, 8), white, baseY + 28.2);
  add(new THREE.ConeGeometry(2.2, 13, 8), white, baseY + 36.4);
  add(new THREE.SphereGeometry(0.45, 10, 8), gold, baseY + 43.2);
  add(new THREE.CylinderGeometry(0.06, 0.06, 2.5, 6), gold, baseY + 44.5);
  g.position.set(x, 0, z);
  return g;
}

// ---------- trees ----------
function makeTrees(positions) {
  const group = new THREE.Group();
  const decid = positions.filter((t) => !t.pine), pines = positions.filter((t) => t.pine);
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 1, 6);
  trunkGeo.translate(0, 0.5, 0);
  const trunkMat = new THREE.MeshLambertMaterial({ color: '#6b4f37' });
  const leafGeo = new THREE.IcosahedronGeometry(1, 1);
  const pineGeo = new THREE.ConeGeometry(1, 1, 7);
  pineGeo.translate(0, 0.5, 0);
  const leafMat = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true });

  const all = positions;
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, all.length);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, decid.length);
  const cones = new THREE.InstancedMesh(pineGeo, leafMat, pines.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color();
  all.forEach((t, i) => {
    const trunkH = t.pine ? t.size * 0.5 : t.size * 0.55;
    m.compose(p.set(t.x, 0, t.z), q.identity(), s.set(t.size / 7, trunkH, t.size / 7));
    trunks.setMatrixAt(i, m);
  });
  decid.forEach((t, i) => {
    const r = t.size * 0.45;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot);
    m.compose(p.set(t.x, t.size * 0.55 + r * 0.75, t.z), q, s.set(r, r * 0.9, r));
    leaves.setMatrixAt(i, m);
    leaves.setColorAt(i, col.setHSL(0.24 + t.hue * 0.07, 0.42 + t.hue * 0.15, 0.3 + t.hue * 0.1));
  });
  pines.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot);
    m.compose(p.set(t.x, t.size * 0.3, t.z), q, s.set(t.size * 0.3, t.size * 1.05, t.size * 0.3));
    cones.setMatrixAt(i, m);
    cones.setColorAt(i, col.setHSL(0.36 + t.hue * 0.04, 0.38, 0.22 + t.hue * 0.06));
  });
  for (const im of [trunks, leaves, cones]) { im.castShadow = true; im.receiveShadow = false; group.add(im); }
  return group;
}

// =================================================================
export class World {
  constructor(map) {
    this.map = map;
    this.group = new THREE.Group();
    this.solids = []; // building + water polygons for collision
    this.grid = new Grid(32);
    this.roadGrid = new Grid(32);
    this.places = map.places;
    this.pois = map.pois;

    this._buildGround();
    this._buildBuildings();
    this._buildTrees();

    const green = map.places.find((p) => p.n === 'Dartmouth Green');
    this.spawn = green ? { x: green.x, z: green.z } : { x: 0, z: 0 };
  }

  _buildGround() {
    const { bounds: B } = this.map;
    const pad = 1500;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(B.maxX - B.minX + pad * 2, B.maxZ - B.minZ + pad * 2),
      new THREE.MeshLambertMaterial({ color: GROUND_COLOR, depthWrite: false }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set((B.minX + B.maxX) / 2, 0, (B.minZ + B.maxZ) / 2);
    ground.renderOrder = -10;
    ground.receiveShadow = true;
    this.group.add(ground);

    // All flat layers live in one mesh, drawn without depth testing in index order —
    // later layers (paths) paint over earlier ones (lawns) without z-fighting.
    const flatMat = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false, depthTest: false });
    const buf = newBuf();
    for (const a of this.map.areas) {
      addFlatPoly(buf, a, AREA_COLORS[a.t]);
      if (a.t === 'water') this._addSolid({ ...a, h: 0.5, water: true });
    }
    for (const s of this.map.streams) addRibbon(buf, s.pts, s.w, AREA_COLORS.water);
    const byType = { service: [], road: [], path: [] };
    for (const r of this.map.roads) byType[r.t].push(r);
    // Road edges first (slightly wider, darker), then the surface.
    for (const r of byType.road) addRibbon(buf, r.pts, r.w + 1.2, '#8d8f8c');
    for (const t of ['service', 'road', 'path']) for (const r of byType[t]) addRibbon(buf, r.pts, r.w, ROAD_COLORS[t]);
    const flat = meshFromBuf(buf, flatMat);
    flat.renderOrder = -9;
    flat.receiveShadow = true;
    this.group.add(flat);

    for (const r of this.map.roads) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
        const seg = { ax, az, bx, bz, w: r.w, n: r.n, t: r.t };
        const pad2 = r.w / 2 + 1;
        this.roadGrid.insert(seg, Math.min(ax, bx) - pad2, Math.min(az, bz) - pad2, Math.max(ax, bx) + pad2, Math.max(az, bz) + pad2);
      }
    }
  }

  _addSolid(poly) {
    const bb = bbox(poly.pts);
    const s = { ...poly, bb };
    this.solids.push(s);
    this.grid.insert(s, bb.minX, bb.minZ, bb.maxX, bb.maxZ);
    return s;
  }

  _buildBuildings() {
    const walls = newBuf(true), roofs = newBuf();
    let baker = null;
    this.map.buildings.forEach((b, i) => {
      const [wc, rc] = buildingColor(b, i);
      addBuilding(walls, roofs, b, wc, rc);
      this._addSolid(b);
      if (b.n === 'Baker Library') baker = b;
    });
    const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: windowTexture() });
    const roofMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const m of [meshFromBuf(walls, wallMat), meshFromBuf(roofs, roofMat)]) {
      m.castShadow = true; m.receiveShadow = true; this.group.add(m);
    }
    if (baker) {
      const [x, z] = centroid(baker.pts);
      this.group.add(bakerTower(x, z, baker.h));
      this.bakerTowerPos = { x, z };
    }
  }

  _buildTrees() {
    const R = rng(1769);
    const trees = [];
    const ok = (x, z, clearance = 2.5) => {
      if (this.solidAt(x, z, clearance)) return false;
      for (const s of this.roadGrid.query(x - 8, z - 8, x + 8, z + 8)) {
        const c = closestOnSeg(x, z, s.ax, s.az, s.bx, s.bz);
        if (c.d2 < (s.w / 2 + 1.6) ** 2) return false;
      }
      return true;
    };
    const tree = (x, z, pine) => trees.push({ x, z, pine, size: 6 + R() * 7, rot: R() * 6.28, hue: R() });

    for (const a of this.map.areas) {
      if (a.t !== 'grass' && a.t !== 'wood') continue;
      const bb = bbox(a.pts);
      const areaM2 = Math.abs(signedArea(a.pts));
      const isGreen = a.n === 'Dartmouth Green';
      const density = a.t === 'wood' ? 1 / 70 : isGreen ? 1 / 90 : 1 / 320;
      const n = Math.min(1500, Math.floor(areaM2 * density));
      for (let i = 0; i < n; i++) {
        const x = bb.minX + R() * (bb.maxX - bb.minX), z = bb.minZ + R() * (bb.maxZ - bb.minZ);
        if (!pointInPoly(x, z, a)) continue;
        // The Green is an open lawn: keep its trees near the edges.
        if (isGreen && closestOnPoly(x, z, a).d2 > 14 ** 2) continue;
        if (!ok(x, z)) continue;
        tree(x, z, a.t === 'wood' ? R() < 0.55 : R() < 0.15);
      }
    }
    // Hanover is leafy: scatter trees on open ground (yards, verges) outside other areas.
    const B = this.map.bounds;
    const covered = this.map.areas
      .filter((a) => a.t !== 'grass' || a.n === 'Dartmouth Green')
      .map((a) => ({ ...a, bb: bbox(a.pts) }));
    for (let i = 0; i < 9000; i++) {
      const x = B.minX + R() * (B.maxX - B.minX), z = B.minZ + R() * (B.maxZ - B.minZ);
      if (covered.some((a) => x >= a.bb.minX && x <= a.bb.maxX && z >= a.bb.minZ && z <= a.bb.maxZ && pointInPoly(x, z, a))) continue;
      if (!ok(x, z, 3.5)) continue;
      tree(x, z, R() < 0.3);
    }
    this.treeCount = trees.length;
    this.group.add(makeTrees(trees));
  }

  // Is a circle at (x,z) overlapping any building or water body?
  solidAt(x, z, r = 0) {
    for (const s of this.grid.query(x - r, z - r, x + r, z + r)) {
      if (x < s.bb.minX - r || x > s.bb.maxX + r || z < s.bb.minZ - r || z > s.bb.maxZ + r) continue;
      if (pointInPoly(x, z, s)) return s;
      if (r > 0 && closestOnPoly(x, z, s).d2 < r * r) return s;
    }
    return null;
  }

  // Push a circle (player) out of buildings and water. Mutates pos {x, y, z}.
  collide(pos, r) {
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (const s of this.grid.query(pos.x - r, pos.z - r, pos.x + r, pos.z + r)) {
        if (pos.y > s.h + 0.05) continue;
        if (pos.x < s.bb.minX - r || pos.x > s.bb.maxX + r || pos.z < s.bb.minZ - r || pos.z > s.bb.maxZ + r) continue;
        const inside = pointInPoly(pos.x, pos.z, s);
        const c = closestOnPoly(pos.x, pos.z, s);
        if (inside) {
          const d = Math.sqrt(c.d2) || 1e-6;
          pos.x = c.x + ((c.x - pos.x) / d) * r;
          pos.z = c.z + ((c.z - pos.z) / d) * r;
          moved = true;
        } else if (c.d2 < r * r) {
          const d = Math.sqrt(c.d2) || 1e-6;
          pos.x = c.x + ((pos.x - c.x) / d) * r;
          pos.z = c.z + ((pos.z - c.z) / d) * r;
          moved = true;
        }
      }
      if (!moved) break;
    }
    const B = this.map.bounds;
    pos.x = Math.max(B.minX, Math.min(B.maxX, pos.x));
    pos.z = Math.max(B.minZ, Math.min(B.maxZ, pos.z));
  }

  // Human-readable location for the HUD.
  describe(x, z) {
    let best = null, bestD = 18 ** 2;
    for (const s of this.grid.query(x - 18, z - 18, x + 18, z + 18)) {
      if (!s.n || s.water) continue;
      const c = closestOnPoly(x, z, s);
      if (c.d2 < bestD) { bestD = c.d2; best = s.n; }
    }
    if (best) return best;
    for (const a of this.map.areas) {
      if (!a.n || a.t === 'parking') continue;
      if (pointInPoly(x, z, a)) return a.n;
    }
    let road = null, rd = 12 ** 2;
    for (const s of this.roadGrid.query(x - 12, z - 12, x + 12, z + 12)) {
      if (!s.n || s.t === 'service') continue;
      const c = closestOnSeg(x, z, s.ax, s.az, s.bx, s.bz);
      if (c.d2 < rd) { rd = c.d2; road = s.n; }
    }
    return road || 'Hanover, NH';
  }
}
