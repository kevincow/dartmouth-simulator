# Dartmouth Simulator

An open-world, browser-based 3D walk around Dartmouth College and downtown Hanover, NH, built from
OpenStreetMap data. Walk around with other players and challenge anyone nearby to a game of Pong.

Not affiliated with Dartmouth College. Map data © OpenStreetMap contributors (ODbL).

## Run it

```bash
npm install
npm run dev        # game at http://localhost:5173, multiplayer server on :8080
```

Open the game in two browser tabs to try multiplayer.

Production (one process serves both the game and the WebSocket):

```bash
npm run build
npm start          # http://localhost:8080  (set PORT to change)
```

## Controls

| Key | Action |
| --- | --- |
| Click | Look around with the mouse (Esc frees the cursor). You can also drag. |
| WASD / arrows | Move. Shift to sprint, Space to jump, scroll to zoom. |
| F | Challenge the nearest player (within 6 m) to Pong. They accept with Y or decline with N. |
| P | Practice Pong against the CPU. |
| M | Full map. Click a spot to fast-travel there. |
| Tab | See who's online and where they are. |
| Enter | Chat. Messages also show as speech bubbles over your head. |

## How it works

- `scripts/fetch-osm.mjs` downloads buildings, roads, paths, parks, fields and water around campus
  from the free Overpass API. `scripts/build-map.mjs` turns that into `public/map.json`, about 400 KB
  in local meters. `npm run map` reruns both steps. The generated file is committed, so you only
  rerun it to refresh the map or change the area (`BBOX` in `fetch-osm.mjs`).
- `src/world.js` builds the 3D scene from that JSON: the ground, extruded buildings (height comes
  from OSM tags or the building type), Baker Tower, and instanced trees. It also does collision.
- `server/server.js` is a small Node + `ws` server. It relays player positions 10 times a second
  and chat. It also runs each Pong match itself at 60 ticks/s (`shared/pong-sim.js`), so neither
  player can cheat. Practice mode runs the same simulation in the browser.
- With no server reachable, the game still works in solo mode.

## Hosting for $0

Everything here is free and open source (Three.js, ws, Vite). Free ways to put it online:

- **One free web service (simplest).** For example Render's free tier. Build command
  `npm install && npm run build`, start command `npm start`. WebSockets work there. The free
  instance sleeps after inactivity, so the first visitor waits roughly 30–60 s for it to wake up.
- **Split setup.** Host `dist/` on free static hosting (GitHub Pages, Cloudflare Pages, Netlify).
  Run only `server/` on a free Node host, and build the client with
  `VITE_SERVER_URL=wss://your-server.example/ws npm run build`.

Keep the OpenStreetMap credit on screen. The ODbL license requires it.

## Ideas / next steps

- Real elevation (the river is about 50 m below the Green); free terrain tiles exist.
- Building interiors (Baker-Berry, Collis, the Hop), a snow / winter mode, day–night cycle.
- Mobile touch controls.
- Pong tables you walk up to in the world; leaderboards.
