#!/usr/bin/env python3
"""
Deterministic Nano Banana 3 -> WebP Chess Piece Asset Pipeline.

Reads 3x2 chroma-magenta sprite sheets from assets-src/:
  <theme>_2d.jpg  and  <theme>_25d.jpg
Produces:
  public/assets/pieces/<theme>/2d/{w,b}_{k,q,r,b,n,p}.webp
  public/assets/pieces/<theme>/25d/{w,b}_{k,q,r,b,n,p}_{base,body,crest}.webp
  public/assets/pieces/manifest.json  (with automated WCAG luminance contrast audit)
"""

from __future__ import annotations

import json
import math
from collections import deque
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / "assets-src"
OUT_DIR = ROOT / "public" / "assets" / "pieces"

THEMES = [
    ("royal-atelier", "Royal Atelier"),
    ("storybook-woodcraft", "Storybook Woodcraft"),
    ("origami-garden", "Origami Garden"),
]

# Exact 3x2 grid order prompted to Nano Banana 3
GRID_PIECES = [
    ("k", 0, 0),
    ("q", 1, 0),
    ("r", 2, 0),
    ("b", 0, 1),
    ("n", 1, 1),
    ("p", 2, 1),
]

# Realistic chess tabletop height proportions in 2.5D (normalized to 256px canvas)
HEIGHT_SCALE_25D = {
    "k": 0.94,
    "q": 0.90,
    "b": 0.84,
    "n": 0.80,
    "r": 0.78,
    "p": 0.68,
}

# Board square reference colors for contrast audit (Light Mode & Dark Mode boards)
BOARD_SQUARES = {
    "lightModeLightSquare": (244, 236, 222),
    "lightModeDarkSquare": (176, 134, 98),
    "darkModeLightSquare": (118, 126, 138),
    "darkModeDarkSquare": (54, 60, 70),
}


def is_magenta_bg(r: int, g: int, b: int) -> bool:
    """Detect chroma-magenta background pixels robustly even under JPEG compression."""
    # Pure magenta has high R, very low G, high B.
    chroma = min(r, b) - g
    return chroma > 65 and r > 120 and b > 120


def magenta_spill_amount(r: int, g: int, b: int) -> float:
    """Estimate fractional magenta spill [0..1] for anti-aliased fringe cleanup."""
    rb_min = min(r, b)
    if rb_min <= g + 18:
        return 0.0
    excess = (rb_min - g) / 255.0
    return max(0.0, min(1.0, (excess - 0.07) / 0.55))


def extract_rgba_from_cell(cell: Image.Image) -> Image.Image:
    """Flood-fill remove chroma-magenta background from borders and despill fringes."""
    rgba = cell.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    visited = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()

    # Seed flood-fill from all 4 cell borders
    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_magenta_bg(r, g, b) and not visited[y][x]:
                visited[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            r, g, b, _ = px[x, y]
            if is_magenta_bg(r, g, b) and not visited[y][x]:
                visited[y][x] = True
                q.append((x, y))

    # 4-connected BFS for contiguous background
    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                r, g, b, _ = px[nx, ny]
                if is_magenta_bg(r, g, b):
                    visited[ny][nx] = True
                    q.append((nx, ny))

    # Also clear any enclosed pure-magenta holes (e.g., between legs/staff/handle)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and is_magenta_bg(r, g, b):
                px[x, y] = (0, 0, 0, 0)

    # Despill and feather 2px border fringes next to transparent pixels
    alpha_band = rgba.getchannel("A")
    eroded = alpha_band.filter(ImageFilter.MinFilter(5))
    e_px = eroded.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if e_px[x, y] == 0:
                spill = magenta_spill_amount(r, g, b)
                if spill > 0.45:
                    px[x, y] = (0, 0, 0, 0)
                elif spill > 0.0:
                    # Clamp R and B down toward neutral warm tone to erase pink halo
                    avg = int((r * 0.25 + g * 0.55 + b * 0.20))
                    new_r = int(r * (1.0 - spill) + avg * spill)
                    new_b = int(b * (1.0 - spill) + avg * spill)
                    new_a = int(a * max(0.0, 1.0 - spill * 1.35))
                    px[x, y] = (new_r, g, new_b, new_a)

    return rgba


def normalize_sprite(sprite: Image.Image, size: int, is_25d: bool, piece: str) -> Image.Image:
    """Trim to opaque bbox and place consistently on a size x size transparent canvas."""
    bbox = sprite.getbbox()
    if not bbox:
        return Image.new("RGBA", (size, size), (0, 0, 0, 0))
    cropped = sprite.crop(bbox)
    cw, ch = cropped.size

    if is_25d:
        target_h = int(size * HEIGHT_SCALE_25D[piece])
        max_w = int(size * 0.88)
        scale = min(target_h / ch, max_w / cw)
        nw, nh = max(1, int(cw * scale)), max(1, int(ch * scale))
        resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        # Bottom-aligned with small breathing room for plinth contact shadow
        ox = (size - nw) // 2
        oy = size - nh - int(size * 0.04)
        canvas.paste(resized, (ox, oy), resized)
        return canvas
    else:
        target = int(size * 0.86)
        scale = min(target / cw, target / ch)
        nw, nh = max(1, int(cw * scale)), max(1, int(ch * scale))
        resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        ox = (size - nw) // 2
        oy = (size - nh) // 2
        canvas.paste(resized, (ox, oy), resized)
        return canvas


def grade_piece_side(img: Image.Image, side: str) -> Image.Image:
    """
    Programmatically grade neutral sculpted master into unmistakable White or Black side
    while preserving interior carving/creases/filigree detail and adding a crisp rim outline.
    """
    out = img.copy()
    w, h = out.size
    px = out.load()

    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
            sat = (max(r, g, b) - min(r, g, b)) / 255.0

            if side == "w":
                # Luminous pearl/alabaster ivory with preserved golden-warm midtones
                l2 = math.pow(lum, 0.72)
                nr = int(min(255, 24 + l2 * 234 + (r - g) * 0.16))
                ng = int(min(255, 22 + l2 * 228))
                nb = int(min(255, 18 + l2 * 214 - sat * 16))
                px[x, y] = (max(0, nr), max(0, ng), max(0, nb), a)
            else:
                # Rich sculpted obsidian/slate-ebony preserving specular relief & cool silver crests
                # S-curve darkens body deeply while keeping carved edges readable
                l_dark = math.pow(lum, 2.25) * 0.52 + max(0.0, lum - 0.72) * 0.55
                nr = int(min(255, 18 + l_dark * 145 + (r - b) * 0.08))
                ng = int(min(255, 22 + l_dark * 155))
                nb = int(min(255, 30 + l_dark * 176))
                px[x, y] = (max(0, nr), max(0, ng), max(0, nb), a)

    # Add crisp high-contrast outer micro-rim so pieces pop on EVERY light/dark square
    alpha = out.getchannel("A")
    dilated = alpha.filter(ImageFilter.MaxFilter(5))
    rim_mask = ImageChops.subtract(dilated, alpha)
    rim_color = (42, 30, 18, 225) if side == "w" else (228, 236, 248, 220)
    rim_layer = Image.new("RGBA", (w, h), rim_color)
    rim_layer.putalpha(rim_mask)

    combined = Image.alpha_composite(rim_layer, out)
    return combined


def build_25d_layers(graded: Image.Image, side: str) -> dict[str, Image.Image]:
    """
    Split a graded 2.5D upright figurine into 3 genuine depth layers:
      - base: lower sculpted plinth + grounded team-colored collar ring (translateZ(0))
      - body: full mid-plane figurine body (translateZ(8px))
      - crest: upper crown/head & high-relief specular detail with feathered alpha (translateZ(18px))
    """
    w, h = graded.size
    bbox = graded.getbbox()
    if not bbox:
        empty = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        return {"base": empty, "body": empty, "crest": empty}

    x0, y0, x1, y1 = bbox
    ph = max(1, y1 - y0)

    # 1. BASE LAYER: bottom 30% of figurine + subtle metallic team plinth ellipse
    base_img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(base_img)
    ring_w = int((x1 - x0) * 0.92)
    ring_h = max(14, int(ph * 0.14))
    cx = (x0 + x1) // 2
    cy = y1 - ring_h // 3
    if side == "w":
        fill_col = (242, 228, 198, 230)
        stroke_col = (182, 140, 62, 255)
    else:
        fill_col = (28, 34, 46, 235)
        stroke_col = (152, 194, 228, 255)
    draw.ellipse(
        (cx - ring_w // 2, cy - ring_h // 2, cx + ring_w // 2, cy + ring_h // 2),
        fill=fill_col,
        outline=stroke_col,
        width=4,
    )
    # Composite lower 28% of piece onto base plinth
    base_cut_y = y1 - int(ph * 0.28)
    base_mask = Image.new("L", (w, h), 0)
    b_draw = ImageDraw.Draw(base_mask)
    b_draw.rectangle((0, base_cut_y, w, h), fill=255)
    base_mask = base_mask.filter(ImageFilter.GaussianBlur(radius=4))
    lower_piece = graded.copy()
    lower_piece.putalpha(ImageChops.multiply(graded.getchannel("A"), base_mask))
    base_img = Image.alpha_composite(base_img, lower_piece)

    # 2. BODY LAYER: full sculpted figurine (core mid-plane)
    body_img = graded.copy()

    # 3. CREST LAYER: upper sculptural crown/head + front specular relief for parallax pop
    crest_cut_y = y0 + int(ph * 0.50)
    crest_mask = Image.new("L", (w, h), 0)
    c_draw = ImageDraw.Draw(crest_mask)
    c_draw.rectangle((0, 0, w, crest_cut_y), fill=255)
    crest_mask = crest_mask.filter(ImageFilter.GaussianBlur(radius=10))
    crest_img = graded.copy()
    crest_alpha = ImageChops.multiply(graded.getchannel("A"), crest_mask)
    crest_img.putalpha(crest_alpha)

    return {"base": base_img, "body": body_img, "crest": crest_img}


def rel_luminance(rgb: tuple[float, float, float]) -> float:
    def ch(v: float) -> float:
        c = v / 255.0
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2])


def contrast_ratio(c1: tuple[float, float, float], c2: tuple[float, float, float]) -> float:
    l1, l2 = rel_luminance(c1), rel_luminance(c2)
    hi, lo = max(l1, l2), min(l1, l2)
    return round((hi + 0.05) / (lo + 0.05), 2)


def mean_opaque_rgb(img: Image.Image) -> tuple[float, float, float]:
    px = img.load()
    w, h = img.size
    sr = sg = sb = cnt = 0
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 128:
                sr += r
                sg += g
                sb += b
                cnt += 1
    if cnt == 0:
        return (128.0, 128.0, 128.0)
    return (sr / cnt, sg / cnt, sb / cnt)


def process_all() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest: dict = {"themes": {}, "contrastAudit": {}}

    for theme_id, label in THEMES:
        sheet_2d = Image.open(SRC_DIR / f"{theme_id}_2d.jpg")
        sheet_25d = Image.open(SRC_DIR / f"{theme_id}_25d.jpg")

        out_2d = OUT_DIR / theme_id / "2d"
        out_25d = OUT_DIR / theme_id / "25d"
        out_2d.mkdir(parents=True, exist_ok=True)
        out_25d.mkdir(parents=True, exist_ok=True)

        w2, h2 = sheet_2d.size
        cw2, ch2 = w2 // 3, h2 // 2
        w3, h3 = sheet_25d.size
        cw3, ch3 = w3 // 3, h3 // 2

        theme_entry: dict = {"id": theme_id, "label": label, "pieces": {}}
        w_lums: list[tuple[float, float, float]] = []
        b_lums: list[tuple[float, float, float]] = []

        for piece, col, row in GRID_PIECES:
            cell_2d = sheet_2d.crop((col * cw2, row * ch2, (col + 1) * cw2, (row + 1) * ch2))
            cell_25d = sheet_25d.crop((col * cw3, row * ch3, (col + 1) * cw3, (row + 1) * ch3))

            raw_2d = normalize_sprite(extract_rgba_from_cell(cell_2d), 256, is_25d=False, piece=piece)
            raw_25d = normalize_sprite(extract_rgba_from_cell(cell_25d), 256, is_25d=True, piece=piece)

            theme_entry["pieces"][piece] = {}

            for side in ("w", "b"):
                g2d = grade_piece_side(raw_2d, side)
                p2d = out_2d / f"{side}_{piece}.webp"
                g2d.save(p2d, format="WEBP", quality=92, method=6)

                g25d = grade_piece_side(raw_25d, side)
                layers = build_25d_layers(g25d, side)
                layer_paths: dict[str, str] = {}
                for lname, limage in layers.items():
                    pl = out_25d / f"{side}_{piece}_{lname}.webp"
                    limage.save(pl, format="WEBP", quality=92, method=6)
                    layer_paths[lname] = f"/assets/pieces/{theme_id}/25d/{side}_{piece}_{lname}.webp"

                mean_rgb = mean_opaque_rgb(g25d)
                if side == "w":
                    w_lums.append(mean_rgb)
                else:
                    b_lums.append(mean_rgb)

                theme_entry["pieces"][piece][side] = {
                    "sprite2d": f"/assets/pieces/{theme_id}/2d/{side}_{piece}.webp",
                    "layers25d": layer_paths,
                }

        avg_w = tuple(sum(c[i] for c in w_lums) / len(w_lums) for i in range(3))
        avg_b = tuple(sum(c[i] for c in b_lums) / len(b_lums) for i in range(3))

        manifest["themes"][theme_id] = theme_entry
        manifest["contrastAudit"][theme_id] = {
            "whiteVsBlackSeparation": contrast_ratio(avg_w, avg_b),
            "whiteMeanRgb": [round(v, 1) for v in avg_w],
            "blackMeanRgb": [round(v, 1) for v in avg_b],
            "whiteAgainstDarkSquares": {
                k: contrast_ratio(avg_w, v) for k, v in BOARD_SQUARES.items() if "Dark" in k
            },
            "blackAgainstLightSquares": {
                k: contrast_ratio(avg_b, v) for k, v in BOARD_SQUARES.items() if "Light" in k
            },
        }
        print(f"Built theme '{theme_id}': W/B separation ratio = {manifest['contrastAudit'][theme_id]['whiteVsBlackSeparation']}:1")

    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_DIR / 'manifest.json'}")


if __name__ == "__main__":
    process_all()
