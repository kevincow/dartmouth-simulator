// Procedural building renderer: facades (brick, clapboard, stone, glass...), roofs (flat with cornice,
// gable, hip, mansard, barrel) and add-on features (cupolas, porticos, steeples, chimneys, domes).
// Each building's look comes from resolveStyle() in buildingStyles.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { signedArea, centroid, closestOnSeg } from './geo.js';
import { resolveStyle } from './buildingStyles.js';

const CELL_W = 3.6; // meters of wall per texture repeat (one window bay)

// ======================= facade textures =======================
const texCache = new Map();

function facadeTexture(key, draw) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  texCache.set(key, t);
  return t;
}

function shade(hex, amt) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + amt)));
  return '#' + c.getHexString();
}

// Deterministic noise for texture details.
function prng(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function drawWallSurface(g, facade, wall) {
  const R = prng(7);
  g.fillStyle = wall;
  g.fillRect(0, 0, 128, 128);
  switch (facade) {
    case 'brick': {
      for (let y = 0; y < 128; y += 4) {
        const off = (y / 4) % 2 ? 0 : 5;
        for (let x = -off; x < 128; x += 10) {
          g.fillStyle = shade(wall, (R() - 0.5) * 0.07);
          g.fillRect(x + 1, y + 1, 9, 3);
        }
      }
      g.fillStyle = 'rgba(235,225,215,0.18)';
      for (let y = 0; y < 128; y += 4) g.fillRect(0, y, 128, 1);
      break;
    }
    case 'clapboard':
    case 'siding':
      for (let y = 0; y < 128; y += 5) {
        g.fillStyle = 'rgba(0,0,0,0.10)';
        g.fillRect(0, y, 128, 1);
        g.fillStyle = 'rgba(255,255,255,0.10)';
        g.fillRect(0, y + 1, 128, 1);
      }
      // corner boards read as vertical trim at the cell edges
      break;
    case 'shingle':
      for (let y = 0; y < 128; y += 7) {
        for (let x = (y / 7) % 2 ? -4 : 0; x < 128; x += 8) {
          g.fillStyle = shade(wall, (R() - 0.5) * 0.08);
          g.fillRect(x, y, 7, 6);
        }
      }
      break;
    case 'stone':
    case 'granite':
    case 'brownstone': {
      for (let y = 0; y < 128; y += 16) {
        let x = -R() * 20;
        while (x < 128) {
          const w = 18 + R() * 22;
          g.fillStyle = shade(wall, (R() - 0.5) * 0.12);
          g.fillRect(x + 1, y + 1, w - 2, 14);
          x += w;
        }
      }
      break;
    }
    case 'concrete':
      for (let i = 0; i < 400; i++) {
        g.fillStyle = `rgba(0,0,0,${R() * 0.05})`;
        g.fillRect(R() * 128, R() * 128, 2, 2);
      }
      g.fillStyle = 'rgba(0,0,0,0.10)';
      g.fillRect(0, 0, 128, 1);
      g.fillRect(0, 0, 1, 128);
      break;
    case 'metal':
      for (let x = 0; x < 128; x += 8) {
        g.fillStyle = 'rgba(0,0,0,0.09)';
        g.fillRect(x, 0, 1, 128);
      }
      break;
    case 'stucco':
      for (let i = 0; i < 300; i++) {
        g.fillStyle = `rgba(0,0,0,${R() * 0.04})`;
        g.fillRect(R() * 128, R() * 128, 3, 3);
      }
      break;
  }
}

function glassFill(g, x, y, w, h, glass) {
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, shade(glass, 0.1));
  grad.addColorStop(1, glass);
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
}

function archPath(g, x, y, w, h) {
  const r = w / 2;
  g.beginPath();
  g.moveTo(x, y + h);
  g.lineTo(x, y + r);
  g.arc(x + r, y + r, r, Math.PI, 0);
  g.lineTo(x + w, y + h);
  g.closePath();
}

function drawWindow(g, s) {
  const trim = s.trim, glass = s.glass || '#2d3a46';
  switch (s.window) {
    case 'none':
      break;
    case 'colonial':
    case 'arched': {
      const w = 32, h = 62, x = 64 - w / 2, y = 28;
      if (s.shutters) {
        g.fillStyle = s.shutters;
        g.fillRect(x - 17, y - 1, 13, h + 2);
        g.fillRect(x + w + 4, y - 1, 13, h + 2);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        for (let yy = y + 3; yy < y + h; yy += 5) { g.fillRect(x - 15, yy, 9, 1); g.fillRect(x + w + 6, yy, 9, 1); }
      }
      g.fillStyle = trim;
      if (s.window === 'arched') { archPath(g, x - 4, y - 4, w + 8, h + 8); g.fill(); }
      else g.fillRect(x - 4, y - 4, w + 8, h + 8);
      g.save();
      if (s.window === 'arched') { archPath(g, x, y, w, h); g.clip(); }
      glassFill(g, x, y, w, h, glass);
      g.restore();
      g.fillStyle = trim;
      g.fillRect(x + w / 2 - 1, y, 2, h); // muntins
      for (let k = 1; k < 4; k++) g.fillRect(x, y + (h * k) / 4, w, 2);
      g.fillRect(x - 7, y + h + 4, w + 14, 5); // sill
      if (s.window === 'colonial' && s.facade === 'brick') {
        g.fillStyle = shade(trim, -0.05); // stone lintel
        g.fillRect(x - 6, y - 12, w + 12, 7);
      }
      break;
    }
    case 'lancet': {
      const w = 22, h = 80, x = 64 - w / 2, y = 20;
      g.fillStyle = trim;
      g.beginPath(); g.moveTo(x - 3, y + h + 3); g.lineTo(x - 3, y + 16); g.lineTo(64, y - 10); g.lineTo(x + w + 3, y + 16); g.lineTo(x + w + 3, y + h + 3); g.fill();
      g.fillStyle = glass;
      g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + 16); g.lineTo(64, y - 5); g.lineTo(x + w, y + 16); g.lineTo(x + w, y + h); g.fill();
      break;
    }
    case 'modern': {
      glassFill(g, 12, 16, 104, 84, glass);
      g.fillStyle = trim;
      g.fillRect(10, 14, 108, 3); g.fillRect(10, 99, 108, 3); g.fillRect(10, 14, 3, 88); g.fillRect(115, 14, 3, 88);
      g.fillRect(46, 16, 2, 84); g.fillRect(80, 16, 2, 84);
      break;
    }
    case 'ribbon': {
      glassFill(g, 0, 36, 128, 46, glass);
      g.fillStyle = trim;
      g.fillRect(0, 34, 128, 3); g.fillRect(0, 81, 128, 3);
      for (let x = 0; x < 128; x += 32) g.fillRect(x, 36, 3, 46);
      break;
    }
    case 'curtain': {
      glassFill(g, 0, 0, 128, 128, glass);
      g.fillStyle = trim;
      g.fillRect(0, 0, 128, 4); g.fillRect(0, 0, 4, 128); g.fillRect(64, 0, 2, 128);
      g.fillRect(0, 104, 128, 3);
      break;
    }
    case 'small': { // small square windows, e.g. gyms, warehouses
      const w = 26, h = 24, x = 64 - w / 2, y = 30;
      g.fillStyle = trim; g.fillRect(x - 3, y - 3, w + 6, h + 6);
      glassFill(g, x, y, w, h, glass);
      break;
    }
  }
}

// Wall texture for a style (one bay x one floor).
function wallMaterial(s) {
  const key = ['w', s.facade, s.wall, s.trim, s.window, s.shutters, s.glass].join('|');
  const tex = facadeTexture(key, (g) => {
    drawWallSurface(g, s.facade, s.wall);
    if (s.window === 'tallArch') return; // handled by archMaterial
    drawWindow(g, s);
  });
  return matFor(key, tex);
}

// Full-height arches (one per bay, spanning the whole wall height), e.g. the Hop's facade.
function archMaterial(s) {
  const key = ['arch', s.facade, s.wall, s.trim, s.glass].join('|');
  const tex = facadeTexture(key, (g) => {
    drawWallSurface(g, s.facade, s.wall);
    const glass = s.glass || '#2d3a46';
    g.fillStyle = s.trim;
    archPath(g, 14, 6, 100, 124); g.fill();
    g.save(); archPath(g, 20, 12, 88, 118); g.clip();
    glassFill(g, 20, 12, 88, 118, glass);
    g.fillStyle = s.trim;
    for (let x = 20 + 22; x < 108; x += 22) g.fillRect(x, 12, 2, 118);
    for (let y = 40; y < 128; y += 30) g.fillRect(20, y, 88, 2);
    g.restore();
  });
  return matFor(key, tex);
}

function storefrontMaterial(s) {
  const key = ['store', s.storeColor, s.trim].join('|');
  const tex = facadeTexture(key, (g) => {
    g.fillStyle = s.storeColor || '#2b2b2b';
    g.fillRect(0, 0, 128, 128);
    glassFill(g, 8, 26, 112, 96, '#3b4a55');
    g.fillStyle = 'rgba(255,240,200,0.18)'; // warm interior glow
    g.fillRect(12, 70, 104, 50);
    g.fillStyle = s.storeColor || '#2b2b2b';
    g.fillRect(60, 26, 6, 96);
    g.fillStyle = s.trim;
    g.fillRect(0, 0, 128, 18); // sign band
    g.fillRect(0, 122, 128, 6);
  });
  return matFor(key, tex);
}

const matCache = new Map();
function matFor(key, tex) {
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ map: tex }));
  return matCache.get(key);
}

// ======================= geometry buffers =======================
class TexBuf { // textured walls, grouped per material
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.idx = []; }
  quad(ax, az, bx, bz, y0, y1, u0, u1, v0, v1, nx, nz) {
    const b = this.pos.length / 3;
    this.pos.push(ax, y0, az, ax, y1, az, bx, y0, bz, bx, y1, bz);
    for (let i = 0; i < 4; i++) this.nrm.push(nx, 0, nz);
    this.uv.push(u0, v0, u0, v1, u1, v0, u1, v1);
    this.idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    return new THREE.Mesh(g, mat);
  }
}

class ColorBuf { // flat-colored surfaces (roofs, cornices, gables, features)
  constructor() { this.pos = []; this.col = []; }
  tri(a, b, c, color) {
    const col = new THREE.Color(color);
    // Face normal comes from vertex order (computeVertexNormals on non-indexed geometry = flat shading).
    for (const p of [a, b, c]) { this.pos.push(p[0], p[1], p[2]); this.col.push(col.r, col.g, col.b); }
  }
  // Quad given in counter-clockwise order as seen from its front side.
  quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }
  // Polygon in the horizontal plane at height y (ring of [x,z]), facing up or down.
  flat(ring, holes, y, color, up = true) {
    const contour = ring.map((p) => new THREE.Vector2(p[0], p[1]));
    const hv = (holes || []).map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, hv); } catch { return; }
    const all = contour.concat(...hv);
    for (const [i, j, k] of tris) {
      const A = all[i], B = all[j], C = all[k];
      const cross = (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x);
      // In (x,z), a negative cross means the triangle faces +y.
      const faceUp = cross < 0;
      const [p, q] = faceUp === up ? [B, C] : [C, B];
      this.tri([A.x, y, A.y], [p.x, y, p.y], [q.x, y, q.y], color);
    }
  }
  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return new THREE.Mesh(g, material);
  }
}

// ======================= polygon helpers =======================
// Minimum-area bounding rectangle. u = unit long axis, v = unit short axis.
function obb(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.5) continue;
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [x, z] of pts) {
      const pu = x * ux + z * uz, pv = -x * uz + z * ux;
      minU = Math.min(minU, pu); maxU = Math.max(maxU, pu); minV = Math.min(minV, pv); maxV = Math.max(maxV, pv);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) best = { area, ux, uz, minU, maxU, minV, maxV };
  }
  if (!best) return null;
  let { ux, uz, minU, maxU, minV, maxV } = best;
  const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
  const cx = cu * ux - cv * uz, cz = cu * uz + cv * ux;
  let hl = (maxU - minU) / 2, hw = (maxV - minV) / 2;
  let vx = -uz, vz = ux;
  if (hw > hl) { [hl, hw] = [hw, hl]; [ux, uz, vx, vz] = [vx, vz, -ux, -uz]; }
  return { cx, cz, ux, uz, vx, vz, hl, hw, area: best.area };
}
const at = (o, a, b) => [o.cx + o.ux * a + o.vx * b, o.cz + o.uz * a + o.vz * b];

// Offset a CCW ring inward by d (negative d = outward). Returns null if the result is degenerate.
function insetRing(ring, d) {
  const n = ring.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = ring[(i - 1 + n) % n], c = ring[i], q = ring[(i + 1) % n];
    let e1x = c[0] - p[0], e1z = c[1] - p[1], e2x = q[0] - c[0], e2z = q[1] - c[1];
    const l1 = Math.hypot(e1x, e1z) || 1, l2 = Math.hypot(e2x, e2z) || 1;
    e1x /= l1; e1z /= l1; e2x /= l2; e2z /= l2;
    // inward normals for a CCW ring (area > 0 in x,z) are (-ez, ex)
    const n1x = -e1z, n1z = e1x, n2x = -e2z, n2z = e2x;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
    const cos = mx * n1x + mz * n1z;
    const k = d / Math.max(cos, 0.3);
    out.push([c[0] + mx * k, c[1] + mz * k]);
  }
  // Validity: no edge flipped direction, area keeps its sign.
  for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n], a2 = out[i], b2 = out[(i + 1) % n];
    if ((b[0] - a[0]) * (b2[0] - a2[0]) + (b[1] - a[1]) * (b2[1] - a2[1]) <= 0) return null;
  }
  if (signedArea(out) <= 0) return null;
  if (d > 0 && selfIntersects(out)) return null;
  return out;
}

function selfIntersects(r) {
  const n = r.length;
  if (n > 120) return false;
  const inter = (a, b, c, d) => {
    const o = (p, q, s) => Math.sign((q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]));
    return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (inter(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) return true;
    }
  }
  return false;
}

function ccw(ring) { return signedArea(ring) > 0 ? ring : ring.slice().reverse(); }

const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0], NE: [0.7, -0.7], NW: [-0.7, -0.7], SE: [0.7, 0.7], SW: [-0.7, 0.7] };

// ======================= the builder =======================
export class BuildingBuilder {
  constructor(world) {
    this.world = world;
    this.walls = new Map(); // material -> TexBuf
    this.solid = new ColorBuf(); // roofs, cornices, gable ends (double-sided)
    this.parts = []; // feature meshes: [geometry, color]
  }

  wallBuf(mat) {
    if (!this.walls.has(mat)) this.walls.set(mat, new TexBuf());
    return this.walls.get(mat);
  }

  add(b, index) {
    const s = resolveStyle(b, index, this.world);
    b.h = s.eave; // keep collision / labels in sync with the styled height
    const outer = ccw(b.pts);
    const holes = (b.holes || []).map((h) => (signedArea(h) > 0 ? h.slice().reverse() : h));
    const box = obb(outer);
    const rect = box ? Math.abs(signedArea(outer)) / box.area : 0;

    this.addWalls(outer, holes, s, b);
    const roofTop = this.addRoof(outer, holes, s, box, rect);
    this.addFeatures(s, box, roofTop, outer);
    return s;
  }

  addWalls(outer, holes, s, b) {
    const h = s.eave;
    const main = s.window === 'tallArch' ? archMaterial(s) : wallMaterial(s);
    const store = s.storefront ? storefrontMaterial(s) : null;
    const rings = [outer, ...holes];
    for (const ring of rings) {
      let u = 0;
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        const nx = dz / len, nz = -dx / len;
        const u0 = u / CELL_W, u1 = (u + len) / CELL_W;
        u += len;
        const vScale = s.window === 'tallArch' ? h : s.floorH;
        // Storefronts only on the sides that face a street.
        const shop = store && ring === outer && len > 3 && this.facesStreet(ax, az, bx, bz, nx, nz);
        if (shop) {
          const sh = Math.min(4.2, h * 0.5);
          this.wallBuf(store).quad(ax, az, bx, bz, 0, sh, u0, u1, 0, 1, nx, nz);
          this.wallBuf(main).quad(ax, az, bx, bz, sh, h, u0, u1, sh / vScale, h / vScale, nx, nz);
          this.awning(ax, az, bx, bz, nx, nz, sh, s.awning);
        } else {
          this.wallBuf(main).quad(ax, az, bx, bz, 0, h, u0, u1, 0, h / vScale, nx, nz);
        }
      }
    }
  }

  facesStreet(ax, az, bx, bz, nx, nz) {
    const mx = (ax + bx) / 2 + nx * 9, mz = (az + bz) / 2 + nz * 9;
    for (const seg of this.world.roadGrid.query(mx - 8, mz - 8, mx + 8, mz + 8)) {
      if (seg.t !== 'road') continue;
      if (closestOnSeg(mx, mz, seg.ax, seg.az, seg.bx, seg.bz).d2 < 9 * 9) return true;
    }
    return false;
  }

  awning(ax, az, bx, bz, nx, nz, y, color) {
    if (!color) return;
    const out = 1.3, drop = 0.7;
    const a = [ax, y, az], b = [bx, y, bz];
    const c = [bx + nx * out, y - drop, bz + nz * out], d = [ax + nx * out, y - drop, az + nz * out];
    this.solid.quad(a, d, c, b, color);
  }

  // Returns the highest roof point (for placing cupolas).
  addRoof(outer, holes, s, box, rect) {
    const h = s.eave;
    let type = s.roof;
    const pitch = s.pitch;
    const solid = this.solid;
    if (type !== 'flat' && (!box || box.hw < 2)) type = 'flat';

    const rectangular = box && rect > 0.86 && !holes.length;
    if ((type === 'gable' || type === 'hip' || type === 'gambrel') && rectangular) {
      const o = s.overhang;
      const L = box.hl + o, W = box.hw + o;
      const rise = box.hw * pitch;
      const top = h + rise;
      const e = (a, b, y) => { const [x, z] = at(box, a, b); return [x, y, z]; };
      const ey = h - o * pitch; // eave drops a little with the overhang
      if (type === 'gable' || type === 'gambrel') {
        if (type === 'gambrel') {
          // Two-slope barn roof: steep lower, shallow upper.
          const k = 0.55, ky = h + rise * 1.25;
          for (const sgn of [1, -1]) {
            solid.quad(e(-L, sgn * W, ey), e(L, sgn * W, ey), e(L, sgn * W * k, ky), e(-L, sgn * W * k, ky), s.roofColor);
            solid.quad(e(-L, sgn * W * k, ky), e(L, sgn * W * k, ky), e(L, 0, top + rise * 0.15), e(-L, 0, top + rise * 0.15), s.roofColor);
          }
          for (const end of [-box.hl, box.hl]) {
            solid.quad(e(end, -box.hw, h), e(end, box.hw, h), e(end, box.hw * k, ky), e(end, -box.hw * k, ky), s.wall);
            solid.quad(e(end, -box.hw * k, ky), e(end, box.hw * k, ky), e(end, 0, top + rise * 0.15), e(end, 0, top + rise * 0.15), s.wall);
          }
          return top + rise * 0.15;
        }
        for (const sgn of [1, -1]) solid.quad(e(-L, sgn * W, ey), e(L, sgn * W, ey), e(L, 0, top), e(-L, 0, top), s.roofColor);
        for (const end of [-box.hl, box.hl]) solid.tri(e(end, -box.hw, h), e(end, box.hw, h), e(end, 0, top), s.wall);
        return top;
      }
      // hip
      const r = Math.max(0, L - W);
      for (const sgn of [1, -1]) {
        solid.quad(e(-L, sgn * W, ey), e(L, sgn * W, ey), e(r, 0, top), e(-r, 0, top), s.roofColor);
        solid.tri(e(sgn * L, -W, ey), e(sgn * L, W, ey), e(sgn * r, 0, top), s.roofColor);
      }
      return top;
    }

    if (type === 'barrel' && box) {
      // Vaulted roof along the long axis (e.g. a field house).
      const segs = 12, rise = Math.min(box.hw * 0.7, s.barrelRise || box.hw * 0.5);
      for (let i = 0; i < segs; i++) {
        const t0 = -1 + (2 * i) / segs, t1 = -1 + (2 * (i + 1)) / segs;
        const y0 = h + rise * (1 - t0 * t0), y1 = h + rise * (1 - t1 * t1);
        const p = (a, t, y) => { const [x, z] = at(box, a, t * box.hw); return [x, y, z]; };
        solid.quad(p(-box.hl, t0, y0), p(-box.hl, t1, y1), p(box.hl, t1, y1), p(box.hl, t0, y0), s.roofColor);
        for (const end of [-box.hl, box.hl]) solid.tri(p(end, 0, h), p(end, t0, y0), p(end, t1, y1), s.wall);
      }
      // close the end walls below the arc (walls already reach h)
      return h + rise;
    }

    if (type === 'hip' || type === 'gable' || type === 'mansard' || type === 'gambrel') {
      // Irregular footprint: sloped band up to an inset ring, flat top (reads as hipped / mansard).
      const maxD = type === 'mansard' ? 1.6 : Math.min(6, (box ? box.hw : 4) * 0.9);
      const rise = type === 'mansard' ? 3.2 : null;
      let d = maxD, inner = null;
      for (let k = 0; k < 6 && !inner; k++) { inner = insetRing(outer, d); if (!inner) d *= 0.6; }
      if (inner && d > 0.8) {
        const top = h + (rise ?? d * pitch);
        for (let i = 0; i < outer.length; i++) {
          const a = outer[i], b = outer[(i + 1) % outer.length], a2 = inner[i], b2 = inner[(i + 1) % outer.length];
          solid.quad([a[0], h, a[1]], [b[0], h, b[1]], [b2[0], top, b2[1]], [a2[0], top, a2[1]], s.roofColor);
        }
        solid.flat(inner, null, top, shade(s.roofColor, -0.03));
        for (const hole of holes) this.cornice(hole, h, s, true);
        return top;
      }
    }

    // Flat roof with a cornice / parapet.
    solid.flat(outer, holes, h, s.roofColor);
    this.cornice(outer, h, s);
    return h;
  }

  cornice(ring, h, s, isHole = false) {
    if (s.cornice === false) return;
    const depth = s.cornice === 'small' ? 0.15 : 0.35, tall = s.cornice === 'small' ? 0.3 : 0.6;
    const r = isHole ? ccw(ring) : ring;
    const out = insetRing(r, isHole ? depth : -depth);
    if (!out) return;
    const solid = this.solid, c = s.trim;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], a2 = out[i], b2 = out[(i + 1) % r.length];
      solid.quad([a2[0], h - tall, a2[1]], [b2[0], h - tall, b2[1]], [b2[0], h + 0.05, b2[1]], [a2[0], h + 0.05, a2[1]], c);
      solid.quad([a[0], h + 0.05, a[1]], [a2[0], h + 0.05, a2[1]], [b2[0], h + 0.05, b2[1]], [b[0], h + 0.05, b[1]], c);
      solid.quad([a[0], h - tall, a[1]], [b[0], h - tall, b[1]], [b2[0], h - tall, b2[1]], [a2[0], h - tall, a2[1]], shade(c, -0.15));
    }
  }

  // ---------------- features ----------------
  part(geo, color, x, y, z, ry = 0) {
    geo.rotateY(ry);
    geo.translate(x, y, z);
    this.parts.push([geo, color]);
  }

  // Outward side of the OBB that best matches a compass direction.
  side(box, dir) {
    const [dx, dz] = DIRS[dir] || DIRS.S;
    const cands = [
      { a: 0, b: 1, nx: box.vx, nz: box.vz, half: box.hl, dist: box.hw },
      { a: 0, b: -1, nx: -box.vx, nz: -box.vz, half: box.hl, dist: box.hw },
      { a: 1, b: 0, nx: box.ux, nz: box.uz, half: box.hw, dist: box.hl },
      { a: -1, b: 0, nx: -box.ux, nz: -box.uz, half: box.hw, dist: box.hl },
    ];
    let best = cands[0];
    for (const c of cands) if (c.nx * dx + c.nz * dz > best.nx * dx + best.nz * dz) best = c;
    return best;
  }

  addFeatures(s, box, roofTop, outer) {
    if (!box) return;
    if (s.portico) this.portico(s, box);
    if (s.steeple) this.steeple(s, box, roofTop);
    if (s.cupola) this.cupola(s, box, roofTop);
    if (s.chimneys) this.chimneys(s, box, roofTop);
    if (s.dome) this.observatoryDome(s, box);
  }

  cupola(s, box, roofTop) {
    const c = s.cupola;
    const size = c.size || 3;
    let [x, z] = [box.cx, box.cz];
    if (c.offset) [x, z] = at(box, c.offset * box.hl, 0);
    const base = roofTop - 0.4;
    const white = c.color || '#f4f1ea', dark = '#2c3640';
    const yaw = Math.atan2(box.ux, box.uz);
    this.part(new THREE.BoxGeometry(size, size * 0.8, size), white, x, base + size * 0.4, z, yaw);
    let y = base + size * 0.8;
    if (c.clock) {
      for (let i = 0; i < 4; i++) {
        const a = yaw + (i * Math.PI) / 2;
        const g = new THREE.CircleGeometry(size * 0.3, 16);
        this.part(g, '#fbfaf5', x + Math.sin(a) * (size / 2 + 0.02), y - size * 0.4, z + Math.cos(a) * (size / 2 + 0.02), a);
      }
    }
    const lr = size * 0.42, lh = size * 0.95;
    this.part(new THREE.CylinderGeometry(lr, lr, lh, 8), white, x, y + lh / 2, z);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      this.part(new THREE.BoxGeometry(lr * 0.45, lh * 0.65, 0.12), dark, x + Math.sin(a) * lr * 0.93, y + lh / 2, z + Math.cos(a) * lr * 0.93, a);
    }
    y += lh;
    this.part(new THREE.CylinderGeometry(lr * 1.12, lr * 1.12, 0.25, 8), white, x, y + 0.12, z);
    y += 0.25;
    const cap = c.cap || 'dome';
    const capColor = c.capColor || white;
    if (cap === 'dome') {
      this.part(new THREE.SphereGeometry(lr, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), capColor, x, y, z);
      y += lr;
    } else if (cap === 'spire') {
      this.part(new THREE.ConeGeometry(lr * 0.9, size * 2.4, 8), capColor, x, y + size * 1.2, z);
      y += size * 2.4;
    } else if (cap === 'bell') {
      const pts = [];
      for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector2(lr * (1 - t) * (1 - 0.35 * Math.sin(t * Math.PI)), t * lr * 1.3)); }
      this.part(new THREE.LatheGeometry(pts, 8), capColor, x, y, z);
      y += lr * 1.3;
    }
    this.part(new THREE.SphereGeometry(0.18, 8, 6), '#d8b04a', x, y + 0.15, z);
    this.part(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 5), '#3a3a3a', x, y + 0.9, z);
  }

  steeple(s, box, roofTop) {
    const st = s.steeple;
    const sd = this.side(box, s.front || 'S');
    const w = st.size || Math.min(5.5, box.hw * 0.9);
    // Tower stands at the front end of the building, centered on that side.
    const inset = w / 2;
    const x = box.cx + sd.nx * (sd.dist - inset), z = box.cz + sd.nz * (sd.dist - inset);
    const color = st.color || s.wall;
    const yaw = Math.atan2(sd.nx, sd.nz);
    const towerTop = roofTop + (st.tower ?? 5);
    this.part(new THREE.BoxGeometry(w, towerTop, w), color, x, towerTop / 2, z, yaw);
    // belfry stage
    const bw = w * 0.8, bh = w * 0.9;
    this.part(new THREE.BoxGeometry(bw, bh, bw), st.belfryColor || color, x, towerTop + bh / 2, z, yaw);
    for (let i = 0; i < 4; i++) {
      const a = yaw + (i * Math.PI) / 2;
      const g = new THREE.BoxGeometry(bw * 0.4, bh * 0.6, 0.1);
      this.part(g, '#2c3640', x + Math.sin(a) * (bw / 2 + 0.02), towerTop + bh / 2, z + Math.cos(a) * (bw / 2 + 0.02), a);
      if (st.clock) this.part(new THREE.CircleGeometry(w * 0.28, 16), '#fbfaf5', x + Math.sin(a) * (w / 2 + 0.02), towerTop - w * 0.45, z + Math.cos(a) * (w / 2 + 0.02), a);
    }
    let y = towerTop + bh;
    if (st.lantern) {
      this.part(new THREE.CylinderGeometry(bw * 0.38, bw * 0.42, bh * 0.8, 8), color, x, y + bh * 0.4, z);
      y += bh * 0.8;
    }
    const spireH = st.spire ?? w * 3;
    if (spireH > 0) this.part(new THREE.ConeGeometry(bw * 0.5, spireH, st.round ? 12 : 4), st.spireColor || color, x, y + spireH / 2, z, Math.PI / 4 + yaw);
    else this.part(new THREE.BoxGeometry(bw * 1.08, 0.5, bw * 1.08), s.trim, x, y + 0.25, z, yaw); // crenellated / flat top
    this.part(new THREE.SphereGeometry(0.15, 8, 6), '#d8b04a', x, y + spireH + 0.1, z);
  }

  portico(s, box) {
    const p = s.portico;
    const sd = this.side(box, s.front || 'S');
    const n = p.columns || 4;
    const colH = Math.min(s.eave - 0.5, p.height || s.eave * 0.75);
    const width = Math.min(sd.half * 2 - 1, p.width || n * 2.4);
    const depth = p.depth || 3;
    const color = p.color || s.trim;
    // tangent along the side
    const tx = -sd.nz, tz = sd.nx;
    const fx = box.cx + sd.nx * sd.dist, fz = box.cz + sd.nz * sd.dist; // face center
    const yaw = Math.atan2(sd.nx, sd.nz);
    // steps / floor
    this.part(new THREE.BoxGeometry(width + 1, 0.6, depth + 0.6), shade(color, -0.12), fx + sd.nx * (depth / 2), 0.3, fz + sd.nz * (depth / 2), yaw);
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : -width / 2 + 0.5 + ((width - 1) * i) / (n - 1);
      const cx = fx + tx * t + sd.nx * (depth - 0.5), cz = fz + tz * t + sd.nz * (depth - 0.5);
      this.part(new THREE.CylinderGeometry(0.28, 0.34, colH - 0.6, 10), color, cx, 0.6 + (colH - 0.6) / 2, cz);
    }
    // entablature
    this.part(new THREE.BoxGeometry(width, 0.8, depth + 0.2), color, fx + sd.nx * (depth / 2), colH + 0.4, fz + sd.nz * (depth / 2), yaw);
    // pediment (triangular prism)
    if (p.pediment !== false) {
      const ph = Math.min(3, width * 0.22);
      const shape = new THREE.Shape([new THREE.Vector2(-width / 2 - 0.2, 0), new THREE.Vector2(width / 2 + 0.2, 0), new THREE.Vector2(0, ph)]);
      const g = new THREE.ExtrudeGeometry(shape, { depth: depth + 0.4, bevelEnabled: false });
      g.translate(0, 0, -(depth + 0.4) / 2);
      // Shape lies in XY with extrusion along Z; rotate so its depth axis points along the side normal.
      this.part(g, color, fx + sd.nx * (depth / 2), colH + 0.8, fz + sd.nz * (depth / 2), yaw);
    }
  }

  chimneys(s, box, roofTop) {
    const n = s.chimneys;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.35 : -0.75 + (1.5 * i) / (n - 1);
      const [x, z] = at(box, t * box.hl, 0);
      const y0 = s.eave, y1 = roofTop + 1.2;
      this.part(new THREE.BoxGeometry(0.9, y1 - y0, 0.7), s.chimneyColor || '#8a4334', x, (y0 + y1) / 2, z, Math.atan2(box.ux, box.uz));
    }
  }

  observatoryDome(s, box) {
    const d = s.dome;
    const [x, z] = d.offset ? at(box, d.offset * box.hl, 0) : [box.cx, box.cz];
    const r = d.radius || Math.min(3, box.hw * 0.8);
    const base = s.eave;
    this.part(new THREE.CylinderGeometry(r, r, 1.2, 16), s.wall, x, base + 0.6, z);
    this.part(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), d.color || '#c9ced2', x, base + 1.2, z);
  }

  // ---------------- output ----------------
  build() {
    const group = new THREE.Group();
    for (const [mat, buf] of this.walls) {
      const m = buf.mesh(mat);
      m.castShadow = m.receiveShadow = true;
      group.add(m);
    }
    const solid = this.solid.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    solid.castShadow = solid.receiveShadow = true;
    group.add(solid);

    if (this.parts.length) {
      const geos = this.parts.map(([g, color]) => {
        const ng = g.index ? g.toNonIndexed() : g;
        ng.deleteAttribute('uv');
        const c = new THREE.Color(color);
        const n = ng.attributes.position.count;
        const arr = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
        ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
        return ng;
      });
      const merged = mergeGeometries(geos, false);
      const m = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ vertexColors: true }));
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }
    return group;
  }
}

export { obb, centroid };
