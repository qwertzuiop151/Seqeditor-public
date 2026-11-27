"""Generate SeqEditor's app icon (#61) — a stylised DNA double helix.

Writes:
  build/icon.ico    multi-size Windows icon (electron-builder picks this up by convention,
                    and electron/main.cjs points BrowserWindow at it for the window frame
                    and the taskbar)
  build/icon.png    256px master, handy for docs / a future Linux build
  public/favicon.svg  the same mark as vector, for the browser tab of the web build

Design notes (so the next person can tweak it deliberately):
  * The two strands use the app's own palette — forward-primer green and CDS blue — rather
    than a generic teal, so the icon belongs to the product.
  * Everything sits inside a rounded square with generous padding: at 16px the helix must
    still read as "two crossing strands with rungs", so there are few rungs and the strokes
    are heavy.
  * Rendered 6x and downsampled (PIL has no anti-aliased line drawing).

Run:  PYTHONUTF8=1 python scripts/generate-app-icon.py
"""

from __future__ import annotations

import math
import os

from PIL import Image, ImageDraw

SIZE = 256           # logical icon size
SS = 6               # supersampling factor
S = SIZE * SS

BG_TOP = (23, 30, 41)
BG_BOTTOM = (13, 17, 23)
RIM = (74, 144, 217, 90)
STRAND_A = (71, 185, 114)     # APPEARANCE_PALETTE.primerForward
STRAND_B = (127, 178, 229)    # APPEARANCE_PALETTE.cds
RUNG = (198, 212, 228, 165)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def strand_points(phase: float, turns: float, top: float, bottom: float, cx: float, amp: float, n: int = 600):
    """Points of one sinusoidal strand, top to bottom."""
    pts = []
    for i in range(n + 1):
        t = i / n
        y = top + (bottom - top) * t
        x = cx + amp * math.sin(2 * math.pi * turns * t + phase)
        pts.append((x, y))
    return pts


def render(size: int = SIZE, rungs: bool = True) -> Image.Image:
    """One icon at `size` px. Small sizes drop the rungs and thicken the strands: at 16px a
    rung grid turns into mush, and what has to survive is "two strands crossing"."""
    s = size * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # --- background: rounded square with a soft vertical gradient ---
    grad = Image.new("RGBA", (1, s))
    gd = ImageDraw.Draw(grad)
    for y in range(s):
        f = y / (s - 1)
        gd.point((0, y), fill=(
            round(BG_TOP[0] + (BG_BOTTOM[0] - BG_TOP[0]) * f),
            round(BG_TOP[1] + (BG_BOTTOM[1] - BG_TOP[1]) * f),
            round(BG_TOP[2] + (BG_BOTTOM[2] - BG_TOP[2]) * f),
            255,
        ))
    grad = grad.resize((s, s))
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, s - 1, s - 1), radius=int(s * 0.22), fill=255)
    img.paste(grad, (0, 0), mask)
    if size >= 48:
        draw.rounded_rectangle((2 * SS, 2 * SS, s - 1 - 2 * SS, s - 1 - 2 * SS), radius=int(s * 0.20), outline=RIM, width=2 * SS)

    # --- the helix ---
    top, bottom = s * 0.15, s * 0.85
    cx, amp = s * 0.5, s * 0.21
    turns = 1.5
    width = int(s * (0.055 if rungs else 0.075))
    a = strand_points(0.0, turns, top, bottom, cx, amp)
    b = strand_points(math.pi, turns, top, bottom, cx, amp)

    # Rungs belong BEHIND the strands, sit only where the strands are far apart (a rung at a
    # crossing is just a blob), and are inset at both ends so they tuck under the backbones
    # instead of poking through them.
    if rungs:
        n = len(a) - 1
        for i in range(n // 14, n, n // 10):
            x1, y1 = a[i]
            x2, y2 = b[i]
            if abs(x1 - x2) < amp * 0.95:
                continue
            inset = 0.22
            dx = (x2 - x1) * inset
            draw.line([(x1 + dx, y1), (x2 - dx, y2)], fill=RUNG, width=int(s * 0.011))

    # Strokes are STAMPED as overlapping circles along the path rather than drawn with
    # draw.line(width=…): PIL's thick-line routine feathers direction changes, which on a curve
    # this dense showed up as hairs along both backbones. The union of circles has a clean
    # envelope and gives round caps for free.
    def stroke(pts, colour):
        r = width / 2
        for (x, y) in pts:
            draw.ellipse((x - r, y - r, x + r, y + r), fill=colour + (255,))

    stroke(b, STRAND_B)
    stroke(a, STRAND_A)

    return img.resize((size, size), Image.BOX)


def main() -> None:
    build_dir = os.path.join(ROOT, "build")
    os.makedirs(build_dir, exist_ok=True)
    png_path = os.path.join(build_dir, "icon.png")
    ico_path = os.path.join(build_dir, "icon.ico")
    master = render(SIZE, rungs=True)
    master.save(png_path)
    # Each size drawn at its own detail level rather than downsampled from one master.
    frames = [render(px, rungs=px >= 48) for px in (256, 128, 64, 48, 32, 24, 16)]
    frames[0].save(ico_path, sizes=[(f.width, f.height) for f in frames], append_images=frames[1:])
    print("wrote", png_path)
    print("wrote", ico_path)


if __name__ == "__main__":
    main()
