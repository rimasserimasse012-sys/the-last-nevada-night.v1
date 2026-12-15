# THE LAST NIGHT: NEVADA ZOMBIE — UPGRADE TEST REPORT

**Build:** 1.1.2 solo movement + visual update  
**Base:** `THE-LAST-NIGHT-NEVADA-COOP-FIXES.zip`

## Automated verification

| Check | Result | Details |
|---|---|---|
| Static checks | PASS | JavaScript syntax, relative imports, required files, DOM IDs and Three.js entry point. |
| Logic unit tests | PASS | 16/16 tests, including party host authority, kick permission, revive validation and economy. |
| Multiplayer integration | PASS | Two real WebSocket clients; party create/join/start, roster, movement, chat relay, zombie sync, loot, shop, voluntary leave, nickname broadcast, create-after-leave, rejoin-after-leave, host transfer and cleanup. |
| Chat relay | PASS | Party-only broadcast tested with two clients; messages are plain-text rendered in the browser. |
| ZIP integrity | PASS | Verified with `unzip -t` after packaging. |

## Implemented in this upgrade

- Primary menu choices: solo, create party, join party, settings.
- Server-timestamp-aligned day/night cycle and street lighting.
- First-person / third-person toggle (V), with touch camera control.
- Tactical minimap and schematic full map (M).
- Server-validated party chat with message length cap and rate limit.
- Enterable small storefronts with collision-aware door openings and basic interiors.
- More detailed procedural survivor models and role accessories.
- Six additional zombie variants with different stats and visual silhouettes.
- Existing party codes, host permissions, host kick, host transfer, economy, rewards and revive system retained.
- Fixed survivor head-mounted flashlight setup to use the rig neck pivot (prevents `neck is not defined`).
- Fixed the solo starting position and multiplayer rally spawn to use the clear central avenue.
- Changed player collision resolution to axis-separated X/Z checks to prevent sticking against nearby obstacles.
- Refreshed the menu and character selection presentation; added survivor-specific model details and more distinct weapon silhouettes.
- Set an explicit 180-second day/night lighting cycle.
- Fixed voluntary party leave so the transport connection remains active; departing nickname is included in `playerLeft`.

## Verification scope

- `npm test` passes: static checks, 16/16 logic tests, and the two-client raw-WebSocket integration suite including leave/create/rejoin regression checks.
- The browser was not successfully exercised in a graphical session in this environment (the headless browser was blocked by the environment policy), so visual gameplay, WebGL rendering, keyboard movement in-browser, and a full 30-wave playthrough are not claimed as tested. The movement fix is based on code inspection and collision/spawn correction; verify it in Chrome after deployment.

## Known limitations — be transparent

- Characters, zombies, buildings, vehicles and weapons are still procedural low-poly Three.js assets. The reference images were used as design direction; they are not imported AAA-quality scanned models.
- The large multi-storey buildings are exterior structures and are not fully enterable. The smaller storefronts are enterable.
- Vehicles are environmental props and are not drivable in this build.
- Zombie variants share the existing navigation/attack controller; they have different stats and appearance, but not every named variant has a fully unique special ability.
- The map screen is a schematic 2D map, not a high-resolution satellite/cartographic map.
- Automated tests do not replace a real visual test on multiple physical devices. Third-person camera feel, lighting appearance and mobile touch layout should still be checked in Chrome on desktop and Android.
- Browser startup requires internet access to load Three.js from the CDN in the current architecture.

## Deployment

```bash
npm start
```

Open the hosted public URL in a browser. No desktop game client or engine installation is required.
