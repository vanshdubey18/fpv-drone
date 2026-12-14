# 🐕 Desktop Dog

![sit, walk, run, happy, sleep](docs/preview.png)

Alex, your golden retriever, living on your Windows taskbar. He walks along the edge of the
taskbar, runs laps, sits and looks around, barks, and curls up for a nap — and wakes up
and shakes himself off when you come back to the keyboard.

The art is the character sheet in `assets/source/dog-sheet.png`, cut into transparent
sprites. Everything else on your desktop keeps working normally: the dog's window is
click-through except right where the dog is standing.

| | |
|---|---|
| **Click** the dog | pets him (hearts) |
| **Double-click** | he barks |
| **Drag** him | he dangles; drop him anywhere and he falls, lands and shakes it off |
| **Tray icon** (bottom-right, near the clock) | Come here · Say woof · Take a nap · Wake up · Hide · Settings · Quit |
| Tray **left-click** | calls him over to your mouse |
| **Leave the PC** for 2 minutes | he falls asleep (Zzz). Move the mouse and he wakes up |

## Get the Windows app (.exe)

1. On GitHub open the repo's **Actions** tab → **Build Desktop Dog (Windows .exe)** → the latest green run.
2. Under **Artifacts** download **DesktopDog-windows**, unzip, and double-click `DesktopDog.exe`.
   (Nothing to install. To make a permanent download link, push a tag named `dog-v1.0.0` and the
   exe is attached to the repo's **Releases** page.)
3. Windows may show *"Windows protected your PC"* because the exe isn't code-signed:
   click **More info → Run anyway**.

Build it again any time: Actions → *Build Desktop Dog* → **Run workflow**.

## Or run from source

Needs [Node.js](https://nodejs.org) 18+.

```
cd desktop-dog
npm install
npm start          # or just double-click Start-DogPet.bat
npm run dist       # builds dist/DesktopDog.exe (on Windows)
```

## Settings (tray → Settings…)

Name · size · energy (lazy ↔ hyper) · how long until he naps · standing height (nudge it if his
paws float above / sink into your taskbar) · bark sounds · start with Windows.
Saved to `%APPDATA%\Desktop Dog\config.json`.

## Use different pictures

Open the sprites folder from the tray (**Open sprites folder**) and drop PNGs in it. Any file you
add replaces the matching built-in pose; anything you leave out keeps the default:

| file | used for | built-in faces |
|---|---|---|
| `walk.png` | walking | right |
| `run.png` | running (bounding leaps), being carried, falling | left |
| `sit_front.png`, `sit_side.png` | sitting / idling (he swaps between them) | front |
| `sit_cap.png` | happy when petted | front |
| `sleep.png` | sleeping | left |

* **Real animation:** supply numbered frames instead — `walk_1.png`, `walk_2.png`, … (up to 32).
  They play as a flip-book at 8 fps.
* **Transparent background, feet at the bottom edge** of each picture, drawn at about 2× the
  final size (the built-in ones are ~300 px wide).
* If a picture faces the other way, or you want it bigger/smaller or a different frame rate, add a
  `sprites.json` next to your PNGs, e.g. `{ "walk": { "faces": "left", "scale": 1.2, "fps": 10 } }`.

Re-cutting from a new character sheet: edit the pose boxes at the top of
`scripts/cutout.py`, then `python3 scripts/cutout.py your-sheet.png`
(needs `pip install pillow numpy scipy`).

## How it works

`main.js` opens one transparent, always-on-top window the size of the screen's *work area*
(screen minus taskbar), so its bottom edge is exactly the top of the taskbar. The window ignores the
mouse except while the cursor is over the dog. `renderer/pet.js` is a small state machine
(sit → walk → run → bark → nap …) that animates the sprites with squash-and-stretch, hop-bobs and
bounding leaps. It runs on the primary monitor.

Try it in any browser without installing anything: serve this folder and open `demo.html`
(a pretend desktop running the very same code).

## Troubleshooting

* **Taskbar on the side/top, or auto-hidden** — he walks along the bottom edge of the screen instead.
* **Dog behind the taskbar / floating** — Settings → *Standing height*.
* **Closed by accident** — he lives in the tray; look under the `^` arrow near the clock.
* **A second copy won't start** — by design; launching again just opens Settings.

## Plain download link (no GitHub login)

Every build of the default branch also updates a one-commit branch called `dog-download`:

`https://github.com/vanshdubey18/fpv-drone/raw/dog-download/DesktopDog.zip`

Unzip it and double-click `DesktopDog.exe`.
