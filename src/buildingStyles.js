// How each building looks. Named landmarks come from web research (Wikipedia, Dartmouth
// alumni magazine archives, architects' pages); everything else falls back to rules
// based on building type and location (Hanover houses, Main Street blocks, brick halls).
import { signedArea, centroid, closestOnSeg, rng, hashStr } from './geo.js';

const SLATE = '#4a4f55', DARK_SLATE = '#3e4247', COPPER = '#6fa58c', WHITE = '#f4f2ec', TRIM = '#f2f0ea';
const BRICK = '#8f3f30';

// Georgian Revival red brick with white trim and slate roof, the default campus look.
const georgian = (o = {}) => ({ facade: 'brick', wall: BRICK, trim: TRIM, window: 'colonial', roof: 'hip', roofColor: SLATE, pitch: 0.55, ...o });
const whiteRow = (o = {}) => ({ facade: 'clapboard', wall: WHITE, trim: '#ffffff', window: 'colonial', roof: 'gable', roofColor: SLATE, pitch: 0.6, front: 'W', chimneys: 4, ...o });

export const LANDMARKS = {
  // ---- Dartmouth Row (east side of the Green) ----
  'Dartmouth Hall': whiteRow({ roof: 'hip', stories: 3, chimneys: 4,
    cupola: { size: 3.4, cap: 'dome' }, portico: { columns: 0, depth: 0.7, width: 16 } }),
  'Wentworth Hall': whiteRow({ stories: 3 }),
  'Thornton Hall': whiteRow({ stories: 3 }),
  'Reed Hall': whiteRow({ roof: 'hip', pitch: 0.35, stories: 3, shutters: '#2f3b2f', chimneys: 6 }),
  'Rollins Chapel': { facade: 'granite', wall: '#b88a7a', trim: '#8e3b2e', window: 'arched', roof: 'gable', roofColor: DARK_SLATE, pitch: 1.0, stories: 2, floorH: 5, front: 'W' },
  'Wilson Hall': { facade: 'brick', wall: '#7a2e24', trim: '#8e3b2e', window: 'arched', roof: 'hip', roofColor: DARK_SLATE, pitch: 0.9, stories: 2, floorH: 4.5 },

  // ---- around the Green ----
  'Baker Library': georgian({ wall: '#9e3b2c', window: 'arched', roof: 'gable', stories: 3, floorH: 4, front: 'S' }),
  'Berry Library': { facade: 'brick', wall: '#9a4434', trim: '#d9d9d9', window: 'modern', glass: '#33414c', roof: 'flat', roofColor: '#555555', stories: 4 },
  'Webster Hall': { facade: 'brick', wall: '#8e3a2a', trim: '#d8cfbf', window: 'arched', roof: 'hip', roofColor: COPPER, pitch: 0.35, stories: 2, floorH: 6, front: 'S',
    portico: { columns: 4, color: '#d8cfbf', depth: 3.5 } },
  'Parkhurst Hall': georgian({ stories: 3, front: 'E' }),
  'McNutt Hall': georgian({ stories: 3, front: 'E', portico: { columns: 0, depth: 0.7 } }),
  'Collis Student Center': georgian({ stories: 3, front: 'E', portico: { columns: 6, depth: 3.5, height: 4.2, pediment: false } }),
  'Robinson Hall': georgian({ trim: '#d8cfbf', stories: 3, front: 'E' }),
  'Silsby Hall': georgian({ roof: 'gable', stories: 3, chimneys: 2 }),
  'Rockefeller Center': georgian({ roof: 'gable', stories: 3, chimneys: 2 }),
  'Carpenter Hall': georgian({ roof: 'gable', stories: 3, front: 'W' }),
  'Sanborn House': georgian({ roof: 'gable', stories: 3, chimneys: 2, front: 'S' }),
  'Bartlett Hall': { facade: 'brick', wall: '#8a3a2c', trim: '#7a3b2e', window: 'arched', roof: 'hip', roofColor: DARK_SLATE, pitch: 0.9, stories: 3 },
  'Kemeny Hall': georgian({ wall: '#9a4434', trim: '#edebe4', roof: 'gable', stories: 3 }),
  'Haldeman Center': georgian({ wall: '#9a4434', trim: '#edebe4', roof: 'gable', stories: 3 }),
  'Shattuck Observatory': georgian({ wall: '#9a4434', roof: 'hip', pitch: 0.3, stories: 2, floorH: 3.2, dome: { radius: 3, color: '#a8adb2' } }),
  'The Church of Christ at Dartmouth College': { facade: 'clapboard', wall: '#f7f7f2', trim: '#ffffff', window: 'arched', roof: 'gable', roofColor: '#3a3a3a', pitch: 0.6,
    stories: 2, floorH: 4.5, front: 'W', steeple: { color: '#f7f7f2', tower: 4, lantern: true, spire: 14, round: true, clock: true }, portico: { columns: 4, depth: 3 } },
  'Blunt Alumni Center': georgian({ facade: 'brick', wall: '#f2efe8', roof: 'gable', stories: 3, chimneys: 2, portico: { columns: 4, depth: 2.6 } }),
  "President's House": georgian({ roof: 'hip', stories: 2.5, floorH: 3.4, chimneys: 4, front: 'S', portico: { columns: 2, depth: 2.2, height: 4 } }),
  'Hanover Inn Dartmouth': georgian({ roof: 'mansard', stories: 5, floorH: 3.3, chimneys: 2, front: 'W' }),
  'Class of 1953 Commons': georgian({ roof: 'gable', window: 'arched', stories: 2, floorH: 4.5 }),

  // ---- arts district ----
  'Hopkins Center for the Arts': { facade: 'brick', wall: '#8e3b2e', trim: '#e8e4da', window: 'tallArch', glass: '#3a4954', roof: 'barrel', barrelRise: 2.5, roofColor: '#6e6a64', stories: 3, floorH: 4.5, front: 'N' },
  'Black Family Visual Arts Center': { facade: 'stone', wall: '#3f4448', trim: '#5a5e62', window: 'modern', glass: '#7d93a3', roof: 'flat', roofColor: '#6b6b6b', stories: 4, floorH: 4.2, cornice: 'small' },
  'Hood Museum of Art': { facade: 'brick', wall: '#e6e1d6', trim: '#6f6f6f', window: 'none', roof: 'flat', roofColor: '#7a7a7a', stories: 3, floorH: 4.5, cornice: 'small' },

  // ---- sciences / north campus ----
  'Class of 1978 Life Sciences Center': georgian({ wall: '#8e3f30', trim: '#f0eee8', roof: 'hip', roofColor: '#7fb59e', pitch: 0.45, stories: 4 }),
  'Fairchild Physical Sciences Center': { facade: 'brick', wall: '#8b3e2f', trim: '#3a3f45', window: 'curtain', glass: '#2e4a66', roof: 'flat', roofColor: '#5e5e5e', stories: 4 },
  'Steele Hall': georgian({ roof: 'gable', stories: 3 }),
  'Wilder Hall': georgian({ stories: 3 }),
  'Burke Laboratory': georgian({ roof: 'flat', stories: 4 }),
  'Moore Psychology Building': georgian({ stories: 4 }),
  'Sudikoff Hall': georgian({ roof: 'gable', stories: 2 }),
  'Remsen Medical Sciences Building': { facade: 'brick', wall: '#8a4636', trim: '#4a4a4a', window: 'ribbon', roof: 'flat', roofColor: '#5e5e5e', stories: 8, cornice: 'small' },
  'Vail Medical Sciences Building': { facade: 'brick', wall: '#8a4636', trim: '#4a4a4a', window: 'ribbon', roof: 'flat', roofColor: '#5e5e5e', stories: 5, cornice: 'small' },

  // ---- west end: Tuck & Thayer ----
  'Tuck Hall': georgian({ roof: 'gable', stories: 3, chimneys: 2, front: 'S' }),
  'Cummings Hall': georgian({ roof: 'gable', stories: 3 }),
  'MacLean Engineering Sciences Center': georgian({ roof: 'flat', window: 'modern', trim: '#eeede8', stories: 4 }),
  'Irving Institute': { facade: 'brick', wall: '#8c3f30', trim: '#eeede8', window: 'curtain', glass: '#8fa6b5', roof: 'flat', roofColor: '#5b6066', stories: 3, floorH: 4 },
  'Murdough Center': { facade: 'brick', wall: '#8a4232', trim: '#3c3c3c', window: 'ribbon', glass: '#3c4a52', roof: 'flat', roofColor: '#5e5e5e', stories: 4 },

  // ---- athletics ----
  'Alumni Gymnasium': georgian({ window: 'arched', stories: 3, floorH: 4.2 }),
  'Berry Sports Center': { facade: 'brick', wall: '#8c4434', trim: '#d8d6d0', window: 'small', roof: 'flat', roofColor: '#6a6a6a', stories: 2, floorH: 6 },
  'Thompson Arena': { facade: 'concrete', wall: '#bdb8ae', trim: '#7a7a7a', window: 'none', roof: 'barrel', barrelRise: 12, roofColor: '#b5b0a6', eave: 6 },
  'Leverone Field House': { facade: 'concrete', wall: '#c2bdb3', trim: '#7a7a7a', window: 'none', roof: 'barrel', barrelRise: 15, roofColor: '#9e9a92', eave: 4 },
  'Davis Varsity House': georgian({ roof: 'gable', stories: 2 }),

  // ---- river ----
  'Fuller Boathouse': { facade: 'clapboard', wall: '#7a5a3e', trim: TRIM, window: 'small', roof: 'gable', roofColor: '#3e3e3e', pitch: 0.6, stories: 2 },
  'Ledyard Canoe Club': { facade: 'siding', wall: '#6e5a45', trim: '#e8e4da', window: 'modern', roof: 'gable', roofColor: '#3f4346', pitch: 0.7, stories: 2 },
};

const HOUSE_WALLS = ['#f3f0e7', '#f3f0e7', '#ece4cf', '#d7dde0', '#e9dfb8', '#c9d3cc', '#8e3f32', '#b9c3c9', '#efe9dd', '#d9cbb0'];
const SHUTTERS = [null, null, '#1f2a24', '#22262b', '#2f3b2f', '#5a2620'];
const HOUSE_ROOFS = ['#3b3f45', '#4a4f55', '#2f3236', '#55504a', '#5e3a2e'];
const AWNINGS = ['#1f5f3f', '#6b1f2a', '#1f2f4f', '#222222', '#7a5a2a', '#004d2c'];
const DOWNTOWN_STREETS = new Set(['Main Street', 'South Main Street', 'Lebanon Street', 'Allen Street', 'South Street', 'Currier Place', 'West Wheelock Street']);

function pick(R, arr) { return arr[Math.floor(R() * arr.length)]; }

function downtown(world, b) {
  const [x, z] = centroid(b.pts);
  for (const s of world.roadGrid.query(x - 30, z - 30, x + 30, z + 30)) {
    if (s.n && DOWNTOWN_STREETS.has(s.n) && closestOnSeg(x, z, s.ax, s.az, s.bx, s.bz).d2 < 26 * 26) return true;
  }
  return false;
}

function ruleStyle(b, R, world) {
  const area = Math.abs(signedArea(b.pts));
  const k = b.k || '';
  const n = b.n || '';
  if (/garage|shed|carport|roof|hut|kiosk/.test(k) && area < 400) {
    return { facade: 'siding', wall: pick(R, ['#8d8f8a', '#a49a86', '#7d6a56', '#e8e4da']), trim: TRIM, window: 'none', roof: 'gable', roofColor: pick(R, HOUSE_ROOFS), pitch: 0.45, eave: 3, floorH: 3 };
  }
  if (/Parking/.test(n) || k === 'parking') {
    return { facade: 'concrete', wall: '#a9a8a2', trim: '#8d8c86', window: 'ribbon', glass: '#2a2c2e', roof: 'flat', roofColor: '#7a7a76', stories: Math.max(2, Math.round(b.h / 3)), floorH: 3, cornice: 'small' };
  }
  if ((!b.n || /commercial|retail|office/.test(k)) && downtown(world, b) && area > 60) {
    const painted = R() < 0.3;
    return {
      facade: painted ? 'clapboard' : 'brick', wall: painted ? pick(R, ['#efe9dd', '#d7dde0', '#e9dfb8']) : pick(R, ['#8f3f30', '#9a4a36', '#7f3a2e', '#a0573e']),
      trim: painted ? '#ffffff' : pick(R, [TRIM, '#d8cfbf', '#2c2c2c']), window: 'colonial', roof: 'flat', roofColor: '#4a4a4a',
      stories: area > 500 ? 3 : 2 + Math.round(R()), storefront: true, storeColor: pick(R, ['#1e2a24', '#2b2b2b', '#3a2a22', '#f2f0ea']), awning: R() < 0.7 ? pick(R, AWNINGS) : null,
    };
  }
  const houseKind = /house|detached|residential|semidetached_house|terrace|bungalow/.test(k);
  if (!b.n && (houseKind || area < 300)) {
    const rect = area < 300;
    return {
      facade: R() < 0.15 ? 'shingle' : 'clapboard', wall: pick(R, HOUSE_WALLS), trim: '#ffffff', window: 'colonial', shutters: pick(R, SHUTTERS),
      roof: R() < 0.8 ? 'gable' : 'hip', roofColor: pick(R, HOUSE_ROOFS), pitch: 0.7 + R() * 0.25, stories: rect && R() < 0.3 ? 1.5 : 2, floorH: 3,
      chimneys: R() < 0.7 ? 1 : 0, chimneyColor: '#8a4334', overhang: 0.45,
    };
  }
  // Fraternities, societies and other named houses: big colonial houses.
  if (b.n && (houseKind || area < 600) && !/Hall|Center|Library|Laboratory|Building/.test(n)) {
    const brick = R() < 0.5;
    return {
      facade: brick ? 'brick' : 'clapboard', wall: brick ? pick(R, ['#8f3f30', '#97452f']) : pick(R, ['#f3f0e7', '#ece4cf', '#d7dde0']), trim: '#ffffff',
      window: 'colonial', shutters: brick ? null : pick(R, SHUTTERS), roof: R() < 0.6 ? 'gable' : 'hip', roofColor: pick(R, HOUSE_ROOFS), pitch: 0.65,
      stories: 3, floorH: 3.2, chimneys: 2, overhang: 0.4, portico: R() < 0.35 ? { columns: 4, depth: 2.4, height: 6 } : null,
    };
  }
  if (b.n || /university|college|dormitory|school|church|public|civic|hospital/.test(k)) {
    const big = area > 2500;
    // Massachusetts Row, the Fayerweathers and most dorms: Georgian brick, slate roofs.
    return georgian({ roof: big ? 'flat' : 'hip', wall: pick(R, ['#8f3f30', '#8a3b2d', '#97452f', '#7f3a2e']), chimneys: big ? 0 : R() < 0.5 ? 2 : 0 });
  }
  // Unnamed larger buildings: apartments / offices in brick or clapboard.
  const brick = R() < 0.55;
  return {
    facade: brick ? 'brick' : 'clapboard', wall: brick ? pick(R, ['#8f3f30', '#9a4a36']) : pick(R, HOUSE_WALLS), trim: '#ffffff', window: 'colonial',
    roof: area > 1500 ? 'flat' : pick(R, ['gable', 'hip']), roofColor: pick(R, HOUSE_ROOFS), pitch: 0.55, stories: Math.max(2, Math.min(4, Math.round(b.h / 3.3))), floorH: 3.2,
  };
}

const DEFAULTS = { facade: 'brick', wall: BRICK, trim: TRIM, window: 'colonial', roof: 'flat', roofColor: SLATE, pitch: 0.55, overhang: 0.3, floorH: 3.6, cornice: true };

export function resolveStyle(b, index, world) {
  const R = rng(hashStr(b.n || '') + index * 7919);
  const landmark = b.n && LANDMARKS[b.n];
  const s = { ...DEFAULTS, ...(landmark || ruleStyle(b, R, world)) };
  if (s.roof !== 'flat' && s.cornice === true) s.cornice = 'small';
  if (s.eave == null) {
    s.eave = s.stories ? s.stories * s.floorH + (s.roof === 'flat' ? 0.8 : 0.4) : b.h;
  }
  return s;
}
