"""Generates the ChannelPilot app icon set (PNG + Windows ICO + favicon) with Pillow.

The mark is authored on the same 64-unit grid as the inline <BrandMark /> SVG,
so the icon and the sidebar mark stay one design.
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src-tauri" / "icons"
PUBLIC = ROOT / "public"
OUT.mkdir(parents=True, exist_ok=True)
PUBLIC.mkdir(parents=True, exist_ok=True)

GRID = 64          # artwork coordinate space
S = 1024           # master icon size
SS = 2             # supersample factor for clean edges
M = S * SS
K = M / GRID


def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)


def ramp(t, stops):
    offs = [s[0] for s in stops]
    cols = np.array([hex_rgb(s[1]) for s in stops])
    return np.stack([np.interp(t, offs, cols[:, c]) for c in range(3)], axis=-1)


def blend(base, color, opacity):
    c = hex_rgb(color) if isinstance(color, str) else color
    return base * (1 - opacity[..., None]) + c * opacity[..., None]


def to_rgba(rgb, alpha):
    arr = np.empty(rgb.shape[:2] + (4,), dtype=np.uint8)
    arr[..., :3] = np.clip(rgb, 0, 255).astype(np.uint8)
    arr[..., 3] = np.clip(alpha * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def rounded_mask(x0, y0, x1, y1, radius):
    m = Image.new("L", (M, M), 0)
    ImageDraw.Draw(m).rounded_rectangle(
        (x0 * K, y0 * K, x1 * K, y1 * K), radius=radius * K, fill=255
    )
    return np.asarray(m, dtype=np.float32) / 255.0


def quad(p0, p1, p2, steps=28):
    pts = []
    for i in range(1, steps + 1):
        t = i / steps
        mt = 1 - t
        pts.append((
            mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
            mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
        ))
    return pts


def build_master():
    gy, gx = np.mgrid[0:M, 0:M].astype(np.float32)
    gx = (gx + 0.5) / K
    gy = (gy + 0.5) / K

    # ---- tile ------------------------------------------------------------
    u = (gx - 2.0) / 60.0
    v = (gy - 2.0) / 60.0
    t = np.clip((u + v) / 2.0, 0.0, 1.0)
    tile_rgb = ramp(t, [(0.0, "#1d3654"), (0.55, "#101f34"), (1.0, "#070c15")])

    # Soft teal sheen from the top-left corner, like light on glass.
    d = np.sqrt(((u - 0.24) / 0.9) ** 2 + ((v - 0.10) / 0.9) ** 2)
    sheen = np.interp(np.clip(d, 0.0, 1.0), [0.0, 0.55, 1.0], [0.34, 0.08, 0.0])
    tile_rgb = blend(tile_rgb, "#8be9e0", sheen)

    tile_mask = rounded_mask(2.0, 2.0, 62.0, 62.0, 17.0)
    canvas = to_rgba(tile_rgb, tile_mask)

    # ---- orbit arc -------------------------------------------------------
    cx, cy, r, half = 32.0, 33.0, 22.0, 1.9
    dx, dy = gx - cx, gy - cy
    rho = np.sqrt(dx * dx + dy * dy)
    ang = np.degrees(np.arctan2(dy, dx)) % 360.0
    arc_mask = ((np.abs(rho - r) <= half) & (ang >= 158.0) & (ang <= 312.0)).astype(np.float32)

    ax0, ay0 = 11.60, 41.24
    ax1, ay1 = 46.72, 16.65
    for ex, ey in ((ax0, ay0), (ax1, ay1)):
        arc_mask = np.maximum(arc_mask, (np.sqrt((gx - ex) ** 2 + (gy - ey) ** 2) <= half).astype(np.float32))

    sx, sy = 11.6, 44.0
    tx, ty = 48.0, 14.0
    at = np.clip(((gx - sx) * (tx - sx) + (gy - sy) * (ty - sy)) / ((tx - sx) ** 2 + (ty - sy) ** 2), 0.0, 1.0)
    arc_rgb = ramp(at, [(0.0, "#22c7b8"), (0.5, "#5eead4"), (1.0, "#d9f99d")])
    canvas.alpha_composite(to_rgba(arc_rgb, arc_mask))

    # ---- pilot dot -------------------------------------------------------
    pdx, pdy = gx - ax1, gy - ay1
    prho = np.sqrt(pdx * pdx + pdy * pdy)
    ring_mask = np.clip(3.5 - prho, 0.0, 1.0)
    canvas.alpha_composite(to_rgba(np.broadcast_to(hex_rgb("#0a1422"), (M, M, 3)), ring_mask))

    hx, hy = ax1 - 0.15 * 6.0, ay1 - 0.20 * 6.0
    pt = np.clip(np.sqrt((gx - hx) ** 2 + (gy - hy) ** 2) / (0.8 * 6.0), 0.0, 1.0)
    dot_rgb = ramp(pt, [(0.0, "#ffc08f"), (0.55, "#ff8a4c"), (1.0, "#f0602a")])
    dot_mask = np.clip(3.0 - prho + 0.5, 0.0, 1.0)
    canvas.alpha_composite(to_rgba(dot_rgb, dot_mask))

    # ---- folded play plane ----------------------------------------------
    d_path = [
        ("M", (20.5, 21.66)),
        ("L", (20.5, 42.34)),
        ("Q", (20.5, 49.5), (26.6, 45.75)),
        ("L", (43.43, 35.42)),
        ("Q", (49.0, 32.0), (43.43, 28.58)),
        ("L", (26.6, 18.25)),
        ("Q", (20.5, 14.5), (20.5, 21.66)),
    ]
    outline = []
    cur = None
    for cmd in d_path:
        if cmd[0] in ("M", "L"):
            cur = cmd[1]
            outline.append(cur)
        elif cmd[0] == "Q":
            outline.extend(quad(cur, cmd[1], cmd[2]))
            cur = cmd[2]

    plane_mask_img = Image.new("L", (M, M), 0)
    ImageDraw.Draw(plane_mask_img).polygon([(x * K, y * K) for x, y in outline], fill=255)
    plane_mask = np.asarray(plane_mask_img, dtype=np.float32) / 255.0

    # Soft cast shadow under the plane.
    shadow = plane_mask_img.filter(ImageFilter.GaussianBlur(1.1 * K))
    shadow_arr = np.asarray(shadow, dtype=np.float32) / 255.0
    shift = int(round(1.0 * K))
    shifted = np.zeros_like(shadow_arr)
    shifted[shift:, :] = shadow_arr[:-shift, :]
    canvas.alpha_composite(to_rgba(np.broadcast_to(hex_rgb("#02060c"), (M, M, 3)), shifted * 0.42))

    pt2 = np.clip(((gx - 20.5) / 28.5 + (gy - 14.5) / 35.0) / 2.0, 0.0, 1.0)
    plane_rgb = ramp(pt2, [(0.0, "#ffffff"), (0.55, "#f2f8f6"), (1.0, "#cfe3df")])
    canvas.alpha_composite(to_rgba(plane_rgb, plane_mask))

    # ---- inner edge highlight -------------------------------------------
    outer = rounded_mask(2.0, 2.0, 62.0, 62.0, 17.0)
    inner = rounded_mask(3.2, 3.2, 60.8, 60.8, 15.8)
    edge_alpha = np.clip(outer - inner, 0.0, 1.0) * np.interp(v, [0.0, 0.5, 1.0], [0.24, 0.05, 0.12])
    canvas.alpha_composite(to_rgba(np.broadcast_to(np.array([255.0, 255.0, 255.0]), (M, M, 3)), edge_alpha))

    # Premultiplied resize keeps antialiased edges free of dark fringes.
    return canvas.convert("RGBa").resize((S, S), Image.LANCZOS).convert("RGBA")


def main():
    master = build_master()
    master.save(OUT / "icon-1024.png")
    master.resize((512, 512), Image.LANCZOS).save(OUT / "icon-512.png")
    for size, name in [(32, "32x32.png"), (128, "128x128.png"), (256, "128x128@2x.png")]:
        master.resize((size, size), Image.LANCZOS).save(OUT / name)
    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    master.resize((256, 256), Image.LANCZOS).save(OUT / "icon.ico", format="ICO", sizes=ico_sizes)
    master.resize((64, 64), Image.LANCZOS).save(PUBLIC / "favicon.png")
    print(f"Icons written to {OUT} and {PUBLIC / 'favicon.png'}")


if __name__ == "__main__":
    main()
