# THE LAST NIGHT: NEVADA ZOMBIE — SURVIVAL UPDATE v1.1.2

Cooperative 3D browser zombie survival shooter. Survive 30 waves in an abandoned Nevada city, solo or with friends.

## REPAIR NOTES (v1.0.1 FIXED)
- **Fixed Initialization Hang:** The original project was stuck at "INITIALIZING..." due to missing JavaScript modules and potential CDN timeouts. This build uses dynamic imports with a 30s watchdog and a readable error panel.
- **Full System Reconstruction:** Rebuilt the 3D engine, procedural character rigs, 30-wave progression, economy, and multiplayer server from the provided HTML shell.
- **Zero-Dependency Multiplayer:** The server now supports raw WebSockets by default, meaning `npm start` works immediately without needing `npm install`.

## INSTALLATION & LAUNCH

1. **Prerequisites:** Node.js 18 or newer.
2. **Extract:** Ensure all files from the ZIP are in a folder.
3. **Launch:**
   ```bash
   npm start
   ```
4. **Play:** Open `http://localhost:3000` in your browser.

## MULTIPLAYER
- The server acts as a lobby and authoritative validator for coins/loot.
- To play with friends, share your **6-character room code** from the MULTIPLAYER menu.
- **Transport:** Prefers Socket.IO (if `npm install` was run) but falls back to a custom Raw WebSocket transport automatically.

## CONTROLS
- **WASD:** Move
- **Mouse:** Aim & Shoot
- **Shift:** Sprint
- **R:** Reload
- **1–5:** Switch Weapons
- **E / Mobile Button:** Loot Caches
- **B:** Weapon Shop
- **U:** Upgrades
- **Esc:** Pause

## TECHNICAL HONESTY (Project Requirements)
- **3D World:** Nevada city is built procedurally in-engine to ensure high performance and zero external asset license issues. Buildings, vehicles, and props are generated at runtime.
- **Characters:** 20 survivors with unique stats use a procedural articulated rig for smooth animations.
- **Audio:** 100% synthesized via Web Audio API. No MP3/WAV files required.
- **Network:** Server-authoritative for economy (coins), loot availability, and hit validation (anti-cheat clamps).

---
*THE LAST NIGHT Studio · Nevada Build*

## Latest co-op fixes

- Multiplayer zombie damage is now host-authoritative and server-checked against the reported zombie/target distance. Stale or out-of-range zombie attack events are ignored, preventing the party host from losing health without a nearby zombie.
- Every survivor has a visible head-mounted flashlight; the local first-person camera also has a headlamp light.
- Teammates see each other's equipped weapon and a short firing pose when a teammate shoots.
- The party host can remove a teammate with the **KICK** control beside their teammate entry.
- A living teammate must look toward a downed player, stand close, and hold **N** continuously for **5 seconds** to revive them. The server verifies the hold duration and distance.
- Players are downed rather than immediately ending the whole party when everyone is temporarily down, so the revive mechanic can be used.

## Stability patch (v1.1.1)

- Fixed survivor head accessory construction to attach through `rig.neck`, eliminating the `neck is not defined` startup exception.
- Fixed voluntary party leave to preserve the live WebSocket connection, allowing the same client to create or join another party without refreshing.
- Added the departing nickname to the `playerLeft` event.
- Added two-client regression coverage for leave, create-after-leave, and rejoin-after-leave.

## Visual / gameplay upgrade (v1.1 co-op polish)

- Main menu now exposes **PLAY SOLO**, **CREATE PARTY**, **JOIN PARTY**, and **SETTINGS** as the primary choices. The existing nickname, character-selection, room-code and host lobby flows remain in place.
- Added a synchronized 3-minute day/night lighting cycle with daylight, moonlight, fog color/density and street lamps. Multiplayer clients use the server's shared game-start timestamp for the cycle.
- Added **V** to switch between first-person and third-person camera views. Third-person camera positioning is collision-adjusted against the world bounds/building colliders. Touch users have a CAMERA button.
- Added a tactical minimap and a larger schematic world map (**M** to open/close), including local and teammate markers.
- Added party-only in-game chat. Press Enter in the chat field to send; the server validates party membership, limits message length, applies a send cooldown and broadcasts only to that party. Chat text is rendered with `textContent` rather than HTML.
- Reworked the small storefronts into enterable interiors with doorway openings, interior floor, shelves, counters and lighting. The larger multi-storey blocks remain solid exterior buildings.
- Improved procedural survivor silhouettes with more rounded body/head geometry, facial details, utility pouches, role accessories and headlamps. The 20 survivor roster remains intact.
- Added additional zombie variants to the wave pool: Toxic, Police, Soldier, Armored, Spitter and Explosive. They use distinct stats and visual equipment; their core navigation/attack controller is shared with the existing zombie AI.
- The existing abandoned cars/trucks remain environmental props. They are not yet drivable; no false vehicle-driving UI is presented.

## Updated controls
- **V:** Toggle first-person / third-person camera.
- **M:** Toggle the full world map.
- **Enter:** Focus/send party chat (multiplayer only).
- **N:** Hold for 5 seconds while looking at a nearby downed teammate to revive.
- Existing WASD, mouse, Shift, R, E, 1–5, B, U and Esc controls are unchanged.

## Run and deploy

```bash
npm start
```

Open `http://localhost:3000`. On hosting, expose the Node service's assigned port and use the generated public URL. The project remains a browser client served by the included Node.js server; Three.js is loaded from the jsDelivr CDN, so the first launch needs internet access.


## Stability + visual update (v1.1.2)
- Fixed the solo/multiplayer initial rally spawn: players now start on the clear central avenue rather than beside the parked truck collider.
- Changed player collision resolution to separate X/Z axes, allowing the survivor to slide along obstacles instead of sticking when moving diagonally.
- Reset movement/fire inputs on each new run and set the default first-person camera explicitly.
- Added a clear 3-minute day/night cycle for changing daylight, moonlight, fog and street lamps.
- Refreshed the main menu, survivor selection cards and weapon silhouettes; added individual survivor identity details to the procedural character models.
