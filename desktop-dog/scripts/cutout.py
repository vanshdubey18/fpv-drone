#!/usr/bin/env python3
"""
Cut the individual dog poses out of a character sheet (white background)
and write transparent PNG sprites + a manifest.

    python3 scripts/cutout.py [sheet.png]

Needs: pillow, numpy, scipy   (pip install pillow numpy scipy)

The sheet layout is described in POSES below as rough boxes (in the 2000x1500
preview coordinates of the original sheet) -- if you replace the sheet with a
different one, adjust those boxes and the "faces" direction of each pose.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parent.parent
SHEET = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "assets/source/dog-sheet.png"
OUT = ROOT / "assets/sprites"
EXPORT_SCALE = 0.40          # sheet px -> exported px (exported art is drawn at 1/2 size => retina-sharp)

# name: (box in 2000x1500 preview coords: x0, y0, x1, y1, which way the dog faces)
POSES = {
    "sit_front": ((150, 100, 640, 740), "front"),
    "sit_side":  ((640, 100, 1130, 740), "front"),
    "walk":      ((1150, 150, 1950, 720), "right"),
    "sleep":     ((40, 780, 700, 1330), "left"),
    "run":       ((700, 780, 1420, 1400), "left"),
    "sit_cap":   ((1440, 760, 1960, 1400), "front"),
}


def main():
    im = Image.open(SHEET).convert("RGB")
    W, H = im.size
    k = W / 2000.0                       # boxes are in 2000px-wide preview coords
    rgb = np.asarray(im).astype(np.int16)
    mn, mx = rgb.min(axis=2), rgb.max(axis=2)

    # --- background = near-white / pale-grey (low chroma) pixels connected to the border,
    #     plus big enclosed pockets (gaps between legs/tail). Small enclosed whites
    #     (teeth, eye highlights) stay part of the dog.
    cand = (mn >= 175) & ((mx - mn) <= 34)
    lab, n = ndi.label(cand)
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    sizes = ndi.sum(cand, lab, index=np.arange(1, n + 1))
    bg = np.zeros_like(cand)
    for i in range(1, n + 1):
        if i in border or sizes[i - 1] > 2500 * k * k:
            bg |= lab == i
    fg = ~bg
    fg = ndi.binary_opening(fg, iterations=1)           # kill 1px fringe specks

    # --- split foreground into separate poses
    flab, fn = ndi.label(fg, structure=np.ones((3, 3)))
    cms = ndi.center_of_mass(fg, flab, range(1, fn + 1))
    areas = ndi.sum(fg, flab, range(1, fn + 1))
    assign = {name: np.zeros_like(fg) for name in POSES}
    for i, (cy, cx) in enumerate(cms, start=1):
        if areas[i - 1] < 400 * k * k:
            continue
        px, py = cx / k, cy / k
        chosen = None
        for name, ((x0, y0, x1, y1), _) in POSES.items():
            if x0 <= px <= x1 and y0 <= py <= y1:
                chosen = name
                break
        if chosen is None:
            print(f"  ! component at ({px:.0f},{py:.0f}) area {areas[i-1]:.0f} is outside every box - skipped")
            continue
        assign[chosen] |= flab == i

    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for name, (_box, faces) in POSES.items():
        mask = assign[name]
        ys, xs = np.where(mask)
        if len(xs) == 0:
            print(f"  ! no pixels for {name}")
            continue
        pad = 6
        x0, x1 = max(xs.min() - pad, 0), min(xs.max() + pad + 1, W)
        y0, y1 = max(ys.min() - pad, 0), min(ys.max() + pad + 1, H)
        m = mask[y0:y1, x0:x1]
        m = ndi.binary_fill_holes(m)                      # no see-through holes inside the body
        m = ndi.binary_erosion(m, iterations=1)           # drop the white fringe
        alpha = Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.9))
        a = np.asarray(alpha).astype(np.float32) / 255.0
        col = np.asarray(im)[y0:y1, x0:x1].astype(np.float32)
        # premultiplied resize => no halos
        pre = np.dstack([col * a[..., None], a * 255.0])
        w, h = int(round((x1 - x0) * EXPORT_SCALE)), int(round((y1 - y0) * EXPORT_SCALE))
        chans = [Image.fromarray(pre[..., c]).resize((w, h), Image.LANCZOS) for c in range(4)]
        arr = np.stack([np.asarray(c) for c in chans], axis=-1).astype(np.float32)
        aa = np.clip(arr[..., 3], 0, 255)
        rgbo = np.where(aa[..., None] > 0.5, arr[..., :3] / np.maximum(aa[..., None] / 255.0, 1e-3), 0)
        out = np.dstack([np.clip(rgbo, 0, 255), aa]).astype(np.uint8)
        Image.fromarray(out, "RGBA").save(OUT / f"{name}.png", optimize=True)
        manifest[name] = {"files": [f"{name}.png"], "faces": faces, "w": w, "h": h}
        print(f"  {name:10s} {w}x{h}  faces {faces}")

    (OUT / "sprites.json").write_text(json.dumps(manifest, indent=2))

    # --- app icon: the sitting dog's head, square, transparent
    sit = Image.open(OUT / "sit_front.png")
    sw, sh = sit.size
    side = int(min(sw, sh * 0.5) * 1.0)
    head = sit.crop(((sw - side) // 2, 0, (sw + side) // 2, side))
    icon = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
    head = head.resize((236, 236), Image.LANCZOS)
    icon.paste(head, (10, 14), head)
    icon.save(ROOT / "assets/icon.png")
    icon.resize((32, 32), Image.LANCZOS).save(ROOT / "assets/tray.png")
    print("wrote sprites, sprites.json, icon.png, tray.png")


if __name__ == "__main__":
    main()
