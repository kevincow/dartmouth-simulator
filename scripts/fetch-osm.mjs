// Downloads raw OpenStreetMap data for Dartmouth + downtown Hanover via Overpass.
// Output: data/raw-osm.json (git-ignored; run `npm run map` to regenerate public/map.json).
import { writeFile, mkdir } from 'node:fs/promises';

// south, west, north, east — campus, Main St / Wheelock St, Occom Pond, river edge.
export const BBOX = [43.6960, -72.3010, 43.7150, -72.2770];

const query = `
[out:json][timeout:90];
(
  way["building"](${BBOX});
  relation["building"](${BBOX});
  way["highway"](${BBOX});
  way["leisure"](${BBOX});
  way["landuse"](${BBOX});
  way["natural"~"water|wood|scrub|grassland"](${BBOX});
  relation["natural"="water"](${BBOX});
  way["waterway"](${BBOX});
  way["amenity"="parking"](${BBOX});
  node["amenity"~"cafe|restaurant|fast_food|bar|pub|library|ice_cream"](${BBOX});
  node["shop"](${BBOX});
);
out body;
>;
out skel qt;
`;

const endpoints = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

let lastErr;
for (const url of endpoints) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'campus-sim-map-builder' },
      body: 'data=' + encodeURIComponent(query),
    });
    if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
    const json = await res.json();
    await mkdir('data', { recursive: true });
    await writeFile('data/raw-osm.json', JSON.stringify(json));
    console.log(`Fetched ${json.elements.length} OSM elements from ${url}`);
    process.exit(0);
  } catch (e) {
    lastErr = e;
    console.warn('Overpass failed:', e.message);
  }
}
throw lastErr;
