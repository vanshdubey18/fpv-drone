# FPV Drone Simulator

A browser-based **FPV (first-person-view) drone simulator** built for real
freestyle/racing practice. Runs in any modern browser — including **iPad
Safari** — with no install and no build step.

![FPV view of the neon race course](docs/preview.png)

## Why it feels like a real quad

- **Acro / Rate mode** flight (no self-leveling). Sticks command body
  **rotation rates**, not tilt angle — release and the quad holds attitude.
  This is what builds real FPV muscle memory.
- **Betaflight "Actual Rates"** curve (center sensitivity, max rate, expo) —
  the same numbers you set on a real quad, so practice transfers 1:1.
- **Raw throttle** = collective thrust out the top of the frame (no altitude
  hold). Thrust-to-weight ~2.9:1 like a 5" freestyle build.
- **Air mode**, gravity, and quadratic aerodynamic drag for a realistic top
  speed and that "falls out of the sky when you chop throttle inverted" feel.

## Two views

- **FPV** — onboard camera, 120° FOV, ~30° uptilt: exactly the goggle view.
- **Chase (LOS)** — smooth 3rd-person follow for line-of-sight orientation.

Toggle with the **VIEW** button (or `V`).

## Controls

| | Touch (iPad) | Keyboard | Gamepad / RC radio |
|---|---|---|---|
| Throttle | Left stick ↕ (holds) | `W` / `S` | Mode 2 axis |
| Yaw | Left stick ↔ | `A` / `D` | Mode 2 axis |
| Pitch | Right stick ↕ | `↑` / `↓` | Mode 2 axis |
| Roll | Right stick ↔ | `←` / `→` | Mode 2 axis |
| View | VIEW button | `V` | — |
| Reset | RESET button | `R` | — |

Plug a real RC transmitter in via USB and it maps automatically (Mode 2).

## The map

An open freestyle/race field with glowing **neon race gates** you fly through,
round **air-gate hoops**, a tall **building** to power-loop, stacked
**shipping containers** (bando vibe), **trees**, **flags**, and a skim wall.

## Run it locally

It's a static site — serve the folder with any web server:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

> Don't open `index.html` as a `file://` URL — ES modules need `http://`.

## Deploy

Any static host works (Vercel, Netlify, GitHub Pages, Cloudflare Pages).
Three.js is **vendored** in `vendor/` so there are no external runtime
dependencies and nothing to build.

## Project layout

```
index.html        importmap + DOM (HUD, sticks, overlay)
styles.css        UI / HUD / virtual-stick styling
src/
  main.js         renderer, sky, lighting, post-processing, game loop
  physics.js      acro flight model (rates, thrust, drag, collisions)
  world.js        map: ground, grass, gates, obstacles, mountains
  drone.js        quad model + FPV & chase cameras
  controls.js     touch sticks + keyboard + gamepad input
  hud.js          speed / altitude / throttle / crash HUD
vendor/           pinned Three.js build + addons (Sky-free, postprocessing)
```
