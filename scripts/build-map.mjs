// Converts data/raw-osm.json into public/map.json in local meters.
// Coordinates: x = meters east, z = meters SOUTH (three.js convention: north is -z).
// Origin is the center of the Dartmouth Green.
import { readFile, writeFile } from 'node:fs/promises';

const ORIGIN = { lat: 43.70305, lon: -72.28870 };
const R = 6378137;
const kx = (Math.PI / 180) * R * Math.cos((ORIGIN.lat * Math.PI) / 180);
const kz = (Math.PI / 180) * R;
const proj = (lat, lon) => [round((lon - ORIGIN.lon) * kx), round(-(lat - ORIGIN.lat) * kz)];
const round = (v) => Math.round(v * 10) / 10;

// Play area (meters) — matches the Overpass bbox, a little inside it.
const B = { minX: -980, maxX: 940, minZ: -1290, maxZ: 760 };

const raw = JSON.parse(await readFile('data/raw-osm.json', 'utf8'));
const nodes = new Map();
const ways = new Map();
for (const e of raw.elements) {
  if (e.type === 'node') nodes.set(e.id, e);
  else if (e.type === 'way') ways.set(e.id, e);
}
const wayPts = (w) => w.nodes.map((id) => nodes.get(id)).filter(Boolean).map((n) => proj(n.lat, n.lon));

// ---- geometry helpers -------------------------------------------------------
function clipPoly(pts) {
  // Sutherland–Hodgman against the play-area box.
  const edges = [
    (p) => p[0] >= B.minX, (p) => p[0] <= B.maxX, (p) => p[1] >= B.minZ, (p) => p[1] <= B.maxZ,
  ];
  const inter = [
    (a, b) => lerpAt(a, b, 0, B.minX), (a, b) => lerpAt(a, b, 0, B.maxX),
    (a, b) => lerpAt(a, b, 1, B.minZ), (a, b) => lerpAt(a, b, 1, B.maxZ),
  ];
  let out = pts;
  for (let i = 0; i < 4; i++) {
    const inp = out; out = [];
    for (let j = 0; j < inp.length; j++) {
      const cur = inp[j], prev = inp[(j + inp.length - 1) % inp.length];
      const ci = edges[i](cur), pi = edges[i](prev);
      if (ci) { if (!pi) out.push(inter[i](prev, cur)); out.push(cur); }
      else if (pi) out.push(inter[i](prev, cur));
    }
    if (!out.length) break;
  }
  return out;
}
function lerpAt(a, b, axis, v) {
  const t = (v - a[axis]) / (b[axis] - a[axis]);
  return [round(a[0] + (b[0] - a[0]) * t), round(a[1] + (b[1] - a[1]) * t)];
}
const inside = (p, m = 0) => p[0] >= B.minX - m && p[0] <= B.maxX + m && p[1] >= B.minZ - m && p[1] <= B.maxZ + m;
function openRing(pts) {
  if (pts.length > 1 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) return pts.slice(0, -1);
  return pts;
}
function area(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
function centroid(pts) {
  let x = 0, z = 0; for (const p of pts) { x += p[0]; z += p[1]; }
  return [round(x / pts.length), round(z / pts.length)];
}
// Joins multipolygon member ways into closed rings.
function stitch(memberWays) {
  const segs = memberWays.map((w) => w.nodes.slice());
  const rings = [];
  while (segs.length) {
    let ring = segs.shift();
    let guard = 0;
    while (ring[0] !== ring.at(-1) && guard++ < 1000) {
      const end = ring.at(-1);
      const i = segs.findIndex((s) => s[0] === end || s.at(-1) === end);
      if (i < 0) break;
      const s = segs.splice(i, 1)[0];
      ring = ring.concat(s[0] === end ? s.slice(1) : s.slice().reverse().slice(1));
    }
    rings.push(ring.map((id) => nodes.get(id)).filter(Boolean).map((n) => proj(n.lat, n.lon)));
  }
  return rings;
}
function polysFromElement(e) {
  if (e.type === 'way') return [{ outer: openRing(wayPts(e)), holes: [] }];
  const outers = stitch(e.members.filter((m) => m.type === 'way' && m.role !== 'inner').map((m) => ways.get(m.ref)).filter(Boolean));
  const inners = stitch(e.members.filter((m) => m.type === 'way' && m.role === 'inner').map((m) => ways.get(m.ref)).filter(Boolean));
  return outers.map((o) => ({ outer: openRing(o), holes: inners.map(openRing) }));
}
function finishPoly(p) {
  let outer = clipPoly(p.outer);
  if (outer.length < 3 || Math.abs(area(outer)) < 4) return null;
  if (area(outer) < 0) outer.reverse(); // consistent winding
  const holes = p.holes.map(clipPoly).filter((h) => h.length >= 3);
  return { pts: outer, holes: holes.length ? holes : undefined };
}

// ---- buildings --------------------------------------------------------------
const TALL = { church: 16, chapel: 16, cathedral: 18, university: 14, college: 14, library: 15, hospital: 18, commercial: 11, retail: 8, dormitory: 13, apartments: 12 };
const SMALL = { garage: 3.5, garages: 3.5, shed: 3, roof: 4, kiosk: 3, hut: 3, cabin: 4, boathouse: 6, service: 4, greenhouse: 4 };
const KNOWN_HEIGHTS = {
  'Baker Library': 22, 'Berry Library': 18, 'Dartmouth Hall': 15, 'Rollins Chapel': 18, 'Hanover Inn Dartmouth': 16,
  'Hopkins Center for the Arts': 14, 'Thompson Arena': 18, 'Leverone Field House': 16, 'Alumni Gymnasium': 16,
  'Kemeny Hall': 16, 'Class of 1978 Life Sciences Center': 20, 'Fairchild Physical Sciences Center': 20, 'Black Family Visual Arts Center': 18,
  'Hanover Public Parking Garage': 12, 'McNutt Hall': 14, 'Collis Student Center': 13, 'Rockefeller Center': 14, 'Webster Hall': 16,
};
function buildingHeight(t) {
  const n = t.name;
  if (n && KNOWN_HEIGHTS[n]) return KNOWN_HEIGHTS[n];
  if (t.height) { const h = parseFloat(t.height); if (h > 0) return h; }
  if (t['building:levels']) { const l = parseFloat(t['building:levels']); if (l > 0) return l * 3.4 + 1.5; }
  if (SMALL[t.building]) return SMALL[t.building];
  if (TALL[t.building]) return TALL[t.building];
  if (t.building === 'house' || t.building === 'detached' || t.building === 'residential') return 8.5;
  if (/Hall|Center|Building|Library|Laboratory/.test(n || '')) return 13;
  return 9;
}
const buildings = [];
for (const e of raw.elements) {
  const t = e.tags;
  if (!t || !t.building || (e.type !== 'way' && e.type !== 'relation')) continue;
  if (t.building === 'roof' && !t.name) continue;
  for (const p of polysFromElement(e)) {
    const poly = finishPoly(p);
    if (!poly) continue;
    buildings.push({
      n: t.name || undefined,
      k: t.building !== 'yes' ? t.building : undefined,
      h: round(buildingHeight(t)),
      ...poly,
    });
  }
}

// ---- roads & paths ----------------------------------------------------------
const ROAD = {
  motorway: ['road', 14], trunk: ['road', 12], primary: ['road', 10], secondary: ['road', 9], tertiary: ['road', 8],
  unclassified: ['road', 6.5], residential: ['road', 6.5], service: ['service', 4], living_street: ['road', 6],
  pedestrian: ['path', 5], footway: ['path', 2.4], path: ['path', 2], cycleway: ['path', 2.4], steps: ['path', 2.4], track: ['path', 3],
};
const roads = [];
for (const w of ways.values()) {
  const t = w.tags;
  if (!t?.highway || !ROAD[t.highway] || t.area === 'yes') continue;
  if (t.footway === 'sidewalk' || t.footway === 'crossing') { /* keep, they make the town look right */ }
  if (t.tunnel === 'yes' || t.indoor === 'yes' || t.level?.startsWith('-')) continue;
  const pts = wayPts(w);
  // Keep only the part of the line near the play area.
  const keep = pts.filter((p, i) => inside(p, 60) || (pts[i - 1] && inside(pts[i - 1], 60)) || (pts[i + 1] && inside(pts[i + 1], 60)));
  if (keep.length < 2) continue;
  const [type, width] = ROAD[t.highway];
  roads.push({ t: type, w: width, n: t.name || undefined, pts: keep });
}

// ---- areas: grass, parks, fields, woods, water, parking -----------------------
function areaType(t) {
  if (t.natural === 'water' || t.water || t.landuse === 'reservoir' || t.landuse === 'basin' || t.waterway === 'riverbank') return 'water';
  if (t.natural === 'wood' || t.landuse === 'forest' || t.natural === 'scrub') return 'wood';
  if (t.leisure === 'pitch' || t.leisure === 'track' || t.leisure === 'stadium') return t.leisure === 'track' ? 'track' : 'pitch';
  if (t.amenity === 'parking') return 'parking';
  if (t.leisure === 'park' || t.leisure === 'garden' || t.leisure === 'golf_course' || t.leisure === 'common' ||
      t.landuse === 'grass' || t.landuse === 'meadow' || t.landuse === 'recreation_ground' || t.landuse === 'village_green' ||
      t.natural === 'grassland' || t.leisure === 'playground') return 'grass';
  return null;
}
const areas = [];
for (const e of raw.elements) {
  const t = e.tags;
  if (!t || t.building || (e.type !== 'way' && e.type !== 'relation')) continue;
  const type = areaType(t);
  if (!type) continue;
  if (e.type === 'way' && e.nodes[0] !== e.nodes.at(-1)) continue; // not a closed area
  for (const p of polysFromElement(e)) {
    const poly = finishPoly(p);
    const name = t.name === 'Connecticut River Reservoir' ? 'Connecticut River' : t.name;
    if (poly) areas.push({ t: type, n: name || undefined, ...poly });
  }
}
// Draw big areas first so small ones (pitches on top of parks) layer correctly.
const order = { wood: 0, grass: 1, parking: 2, pitch: 3, track: 4, water: 5 };
areas.sort((a, b) => order[a.t] - order[b.t] || Math.abs(area(b.pts)) - Math.abs(area(a.pts)));

// Streams as lines
const streams = [];
for (const w of ways.values()) {
  if (w.tags?.waterway === 'stream' || w.tags?.waterway === 'river') {
    const pts = wayPts(w).filter((p) => inside(p, 40));
    if (pts.length >= 2) streams.push({ w: w.tags.waterway === 'river' ? 30 : 2.5, pts });
  }
}

// ---- points of interest (shops, food) ----------------------------------------
const pois = [];
for (const e of raw.elements) {
  if (e.type !== 'node' || !e.tags?.name) continue;
  const t = e.tags;
  const kind = t.amenity || (t.shop ? 'shop' : null);
  if (!kind) continue;
  const [x, z] = proj(e.lat, e.lon);
  if (inside([x, z])) pois.push({ n: t.name, t: kind, x, z });
}

// Named places for labels / minimap / teleport list.
const places = buildings.filter((b) => b.n).map((b) => {
  const [x, z] = centroid(b.pts);
  return { n: b.n, x, z, h: b.h };
});
for (const a of areas) if (a.n && a.t !== 'parking') { const [x, z] = centroid(a.pts); places.push({ n: a.n, x, z, area: a.t }); }

const map = { origin: ORIGIN, bounds: B, buildings, roads, areas, streams, pois, places,
  attribution: '© OpenStreetMap contributors (ODbL)' };
await writeFile('public/map.json', JSON.stringify(map));
const kb = (JSON.stringify(map).length / 1024).toFixed(0);
console.log(`map.json: ${buildings.length} buildings, ${roads.length} roads, ${areas.length} areas, ${streams.length} streams, ${pois.length} POIs — ${kb} KB`);
console.log('Named areas:', areas.filter((a) => a.n).map((a) => `${a.n}(${a.t})`).join(', '));
