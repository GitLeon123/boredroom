#!/usr/bin/env python3
"""Reproducible producer for the 30-second Boredroom blockbuster announcement trailer.

Serves `/home/leon/projects/office365/dist/` locally, drives real live interactions across
all 9 Boredroom Rust/WASM apps in Playwright Chromium (1440x810 exact 16:9), composites
custom Pillow cinema overlays & slow-mo Canvas2D confetti, synthesizes deadpan Hollywood
narration (`edge-tts`) + procedural 48 kHz stereo SFX (`sfx_gen.py`), and masters
`/home/leon/projects/office365/trailer/boredroom_trailer.mp4` (1920x1080, 30fps, H.264/AAC).
"""

from __future__ import annotations

import functools
import http.server
import math
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Callable, List, Sequence, Tuple

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import CDPSession, Page, sync_playwright

from sfx_gen import generate_all_sfx
from toolchain import (
    DEFAULT_FONT_BOLD,
    DEFAULT_FONT_MONO,
    DEFAULT_FONT_REGULAR,
    DEFAULT_FONT_SERIF_BOLD,
    get_chromium_exe,
    get_ffmpeg_exe,
    synthesize_voice,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT_DIR / "dist"
TRAILER_DIR = Path(__file__).resolve().parent
WORK_DIR = TRAILER_DIR / "tmp" / "build"
OUT_MP4 = TRAILER_DIR / "boredroom_trailer.mp4"

FPS = 30
OUT_W, OUT_H = 1920, 1080
CAP_W, CAP_H = 1440, 810


# ============================================================================
# Local Static Server for dist/
# ============================================================================

class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


def start_dist_server() -> Tuple[http.server.ThreadingHTTPServer, int]:
    handler = functools.partial(_QuietHandler, directory=str(DIST_DIR))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, port


# ============================================================================
# Pillow Cinema Overlay & Title Card Renderers (1920x1080)
# ============================================================================

def _draw_star(draw: ImageDraw.ImageDraw, cx: float, cy: float, r_outer: float, fill: tuple) -> None:
    pts = []
    r_inner = r_outer * 0.42
    for i in range(10):
        angle = -math.pi / 2.0 + i * (math.pi / 5.0)
        r = r_outer if i % 2 == 0 else r_inner
        pts.append((cx + r * math.cos(angle), cy + r * math.sin(angle)))
    draw.polygon(pts, fill=fill)


def _obsidian_bg(accent_rgb: Tuple[int, int, int] = (37, 99, 235)) -> Image.Image:
    """Create a rich dark obsidian radial-vignette 1920x1080 background."""
    yy, xx = np.mgrid[0:OUT_H, 0:OUT_W].astype(np.float32)
    nx = (xx - OUT_W * 0.5) / (OUT_W * 0.55)
    ny = (yy - OUT_H * 0.48) / (OUT_H * 0.6)
    dist = np.clip(np.sqrt(nx * nx + ny * ny), 0.0, 1.5)
    glow = np.exp(-(dist * dist) * 1.8)

    r = np.clip(5.0 + glow * (8.0 + accent_rgb[0] * 0.14), 0, 255)
    g = np.clip(7.0 + glow * (11.0 + accent_rgb[1] * 0.14), 0, 255)
    b = np.clip(13.0 + glow * (20.0 + accent_rgb[2] * 0.18), 0, 255)
    a = np.full_like(r, 255.0)
    rgba = np.stack([r, g, b, a], axis=-1).astype(np.uint8)
    return Image.fromarray(rgba, mode="RGBA")


def _draw_letterbox(draw: ImageDraw.ImageDraw, bar_h: int = 24) -> None:
    draw.rectangle([(0, 0), (OUT_W, bar_h)], fill=(6, 8, 14, 242))
    draw.rectangle([(0, OUT_H - bar_h), (OUT_W, OUT_H)], fill=(6, 8, 14, 242))
    draw.line([(0, bar_h), (OUT_W, bar_h)], fill=(51, 65, 85, 130), width=1)
    draw.line([(0, OUT_H - bar_h), (OUT_W, OUT_H - bar_h)], fill=(51, 65, 85, 130), width=1)


def render_nameplate_overlay(
    path: Path,
    eyebrow: str,
    title: str,
    subline: str,
    accent_rgb: Tuple[int, int, int],
    position: str = "bottom-left",
) -> Path:
    """Render a transparent 1920x1080 RGBA cinema letterbox + blockbuster app nameplate."""
    img = Image.new("RGBA", (OUT_W, OUT_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    _draw_letterbox(draw, bar_h=24)

    f_eye = ImageFont.truetype(DEFAULT_FONT_MONO, 22)
    f_title = ImageFont.truetype(DEFAULT_FONT_BOLD, 64)
    f_sub = ImageFont.truetype(DEFAULT_FONT_REGULAR, 26)

    eyebrow_u = eyebrow.upper()
    title_u = title.upper()
    tb_eye = draw.textbbox((0, 0), eyebrow_u, font=f_eye)
    tb_tit = draw.textbbox((0, 0), title_u, font=f_title)
    tb_sub = draw.textbbox((0, 0), subline, font=f_sub) if subline else (0, 0, 0, 0)

    content_w = max(tb_eye[2] - tb_eye[0], tb_tit[2] - tb_tit[0], tb_sub[2] - tb_sub[0])
    card_w = min(max(content_w + 96, 460), OUT_W - 140)
    card_h = 176 if subline else 136

    if position == "bottom-center":
        x0 = (OUT_W - card_w) // 2
        y0 = OUT_H - 40 - card_h - 32
    else:
        x0 = 64
        y0 = OUT_H - 40 - card_h - 32

    # Subtle outer drop shadow
    draw.rounded_rectangle(
        [(x0 + 6, y0 + 10), (x0 + card_w + 6, y0 + card_h + 10)],
        radius=20,
        fill=(0, 0, 0, 145),
    )
    # Frosted obsidian glass nameplate
    draw.rounded_rectangle(
        [(x0, y0), (x0 + card_w, y0 + card_h)],
        radius=20,
        fill=(9, 13, 24, 232),
        outline=(*accent_rgb, 210),
        width=3,
    )
    # Glowing accent bar
    draw.rounded_rectangle(
        [(x0 + 22, y0 + 24), (x0 + 32, y0 + card_h - 24)],
        radius=5,
        fill=(*accent_rgb, 255),
    )

    tx = x0 + 54
    draw.text((tx, y0 + 22), eyebrow_u, font=f_eye, fill=(*accent_rgb, 255))
    draw.text((tx, y0 + 52), title_u, font=f_title, fill=(248, 250, 252, 255))
    if subline:
        draw.text((tx, y0 + 128), subline, font=f_sub, fill=(203, 213, 225, 255))

    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG")
    return path


def render_suite_reveal_overlay(path: Path) -> Path:
    """Translucent IMAX title overlay revealed right on top of the Light->Dark snap."""
    img = Image.new("RGBA", (OUT_W, OUT_H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    _draw_letterbox(draw, bar_h=24)

    # Frosted cinema center banner
    bx0, by0, bx1, by1 = 220, 340, OUT_W - 220, 740
    draw.rounded_rectangle(
        [(bx0 + 8, by0 + 12), (bx1 + 8, by1 + 12)],
        radius=28,
        fill=(0, 0, 0, 175),
    )
    draw.rounded_rectangle(
        [(bx0, by0), (bx1, by1)],
        radius=28,
        fill=(8, 12, 22, 232),
        outline=(59, 130, 246, 220),
        width=3,
    )

    f_eye = ImageFont.truetype(DEFAULT_FONT_MONO, 26)
    f_logo = ImageFont.truetype(DEFAULT_FONT_BOLD, 128)
    f_sub = ImageFont.truetype(DEFAULT_FONT_BOLD, 31)

    eye = "INTRODUCING THE OFFICE SUITE OF THE CENTURY"
    logo = "BOREDROOM"
    sub = "NINE INDEPENDENT APPS.  ONE BROWSER.  100% NATIVE RUST."

    def centered(text: str, y: int, font: ImageFont.FreeTypeFont, fill: tuple) -> None:
        bb = draw.textbbox((0, 0), text, font=font)
        tw = bb[2] - bb[0]
        draw.text(((OUT_W - tw) // 2, y), text, font=font, fill=fill)

    centered(eye, by0 + 48, f_eye, (96, 165, 250, 255))
    draw.rectangle([(OUT_W // 2 - 70, by0 + 94), (OUT_W // 2 + 70, by0 + 99)], fill=(37, 99, 235, 255))
    centered(logo, by0 + 114, f_logo, (248, 250, 252, 255))
    centered(sub, by0 + 290, f_sub, (203, 213, 225, 255))

    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG")
    return path


def render_critic_quote_card(
    path: Path,
    quote: str,
    attribution: str,
    accent_rgb: Tuple[int, int, int] = (245, 158, 11),
) -> Path:
    """Full 1920x1080 dark cinema card with vector gold 5-star rating and serif critic pull-quote."""
    img = _obsidian_bg(accent_rgb)
    draw = ImageDraw.Draw(img)
    _draw_letterbox(draw, bar_h=40)

    # Crisp vector 5-star rating
    star_y = 335
    spacing = 68
    start_x = OUT_W / 2.0 - 2.0 * spacing
    for i in range(5):
        _draw_star(draw, start_x + i * spacing, star_y, 24.0, (250, 204, 21, 255))

    f_quote = ImageFont.truetype(DEFAULT_FONT_SERIF_BOLD, 66)
    f_attr = ImageFont.truetype(DEFAULT_FONT_MONO, 28)

    # Wrap quote cleanly to max 2 balanced lines
    words = quote.split()
    lines: List[str] = []
    cur = ""
    for w in words:
        cand = f"{cur} {w}".strip()
        bb = draw.textbbox((0, 0), cand, font=f_quote)
        if bb[2] - bb[0] > OUT_W - 260 and cur:
            lines.append(cur)
            cur = w
        else:
            cur = cand
    if cur:
        lines.append(cur)

    y = 430 if len(lines) == 2 else 468
    for line in lines:
        bb = draw.textbbox((0, 0), line, font=f_quote)
        tw = bb[2] - bb[0]
        draw.text(((OUT_W - tw) // 2, y), line, font=f_quote, fill=(248, 250, 252, 255))
        y += 92

    draw.rectangle([(OUT_W // 2 - 54, y + 24), (OUT_W // 2 + 54, y + 28)], fill=(*accent_rgb, 255))
    attr_u = f"—  {attribution.upper()}"
    ab = draw.textbbox((0, 0), attr_u, font=f_attr)
    draw.text(((OUT_W - (ab[2] - ab[0])) // 2, y + 52), attr_u, font=f_attr, fill=(148, 163, 184, 255))

    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG")
    return path


def render_finale_lockup_overlay(path: Path) -> Path:
    """Translucent Grand Finale title lockup over live exploding confetti."""
    # Translucent scrim over live exploding confetti
    img = Image.new("RGBA", (OUT_W, OUT_H), (6, 9, 18, 118))
    draw = ImageDraw.Draw(img)
    _draw_letterbox(draw, bar_h=24)

    bx0, by0, bx1, by1 = 150, 250, OUT_W - 150, 820
    draw.rounded_rectangle(
        [(bx0 + 8, by0 + 14), (bx1 + 8, by1 + 14)],
        radius=32,
        fill=(0, 0, 0, 170),
    )
    draw.rounded_rectangle(
        [(bx0, by0), (bx1, by1)],
        radius=32,
        fill=(10, 14, 26, 224),
        outline=(59, 130, 246, 215),
        width=3,
    )

    # Glowing 'B' emblem
    em = 92
    ex0 = (OUT_W - em) // 2
    ey0 = by0 + 42
    draw.rounded_rectangle(
        [(ex0, ey0), (ex0 + em, ey0 + em)],
        radius=24,
        fill=(37, 99, 235, 255),
        outline=(147, 197, 253, 220),
        width=2,
    )
    f_mark = ImageFont.truetype(DEFAULT_FONT_BOLD, 56)
    mb = draw.textbbox((0, 0), "B", font=f_mark)
    draw.text(
        (ex0 + (em - (mb[2] - mb[0])) // 2, ey0 + 13),
        "B",
        font=f_mark,
        fill=(255, 255, 255, 255),
    )

    f_logo = ImageFont.truetype(DEFAULT_FONT_BOLD, 126)
    f_tag = ImageFont.truetype(DEFAULT_FONT_REGULAR, 40)
    f_roster = ImageFont.truetype(DEFAULT_FONT_MONO, 21)

    def centered(text: str, y: int, font: ImageFont.FreeTypeFont, fill: tuple) -> None:
        bb = draw.textbbox((0, 0), text, font=font)
        draw.text(((OUT_W - (bb[2] - bb[0])) // 2, y), text, font=font, fill=fill)

    centered("BOREDROOM", ey0 + em + 20, f_logo, (248, 250, 252, 255))
    centered(
        "Look wildly productive at 60 frames per second.",
        ey0 + em + 174,
        f_tag,
        (203, 213, 225, 255),
    )
    draw.line([(bx0 + 80, by1 - 110), (bx1 - 80, by1 - 110)], fill=(51, 65, 85, 190), width=2)
    centered(
        "TYPO  ·  CELLMATE  ·  SLIDEWAYS  ·  REPLYALL  ·  OVERBOOK  ·  NAPKIN  ·  REDTAPE  ·  HOARD  ·  SQUINT",
        by1 - 74,
        f_roster,
        (96, 165, 250, 255),
    )

    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG")
    return path


def render_punchline_card(path: Path) -> Path:
    """Deadpan black cinema end card."""
    img = _obsidian_bg((37, 99, 235))
    draw = ImageDraw.Draw(img)
    _draw_letterbox(draw, bar_h=40)

    f_eye = ImageFont.truetype(DEFAULT_FONT_MONO, 28)
    f_main = ImageFont.truetype(DEFAULT_FONT_BOLD, 76)
    f_foot = ImageFont.truetype(DEFAULT_FONT_REGULAR, 26)

    def centered(text: str, y: int, font: ImageFont.FreeTypeFont, fill: tuple) -> None:
        bb = draw.textbbox((0, 0), text, font=font)
        draw.text(((OUT_W - (bb[2] - bb[0])) // 2, y), text, font=font, fill=fill)

    centered("COMPILED TO WEBASSEMBLY  ·  100% NATIVE RUST", 390, f_eye, (96, 165, 250, 255))
    centered("Zero printers were harmed.", 468, f_main, (248, 250, 252, 255))
    centered("NOW PLAYING IN YOUR BROWSER", 605, f_foot, (100, 116, 139, 255))

    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG")
    return path


# ============================================================================
# Smooth Live Frame Capture Engine (CDP PNG Sequence -> 1080p 30fps Clip)
# ============================================================================

def _snap_cdp(cdp: CDPSession, out_png: Path) -> None:
    import base64

    res = cdp.send("Page.captureScreenshot", {"format": "png", "fromSurface": True})
    out_png.write_bytes(base64.b64decode(res["data"]))


def _capture_burst(cdp: CDPSession, frame_dir: Path, start_idx: int, count: int, step_fn: Callable[[int], None] | None = None) -> int:
    idx = start_idx
    for i in range(count):
        if step_fn is not None:
            step_fn(i)
        _snap_cdp(cdp, frame_dir / f"f_{idx:04d}.png")
        idx += 1
    return idx


def _encode_sequence_to_clip(
    ffmpeg: str,
    frame_dir: Path,
    frame_count: int,
    duration_s: float,
    out_mp4: Path,
    overlay_png: Path | None = None,
    overlay_enable: str | None = None,
    zoom_from: float = 1.0,
    zoom_to: float = 1.04,
    fade_in_s: float = 0.0,
    fade_out_s: float = 0.0,
    blend_slowmo: bool = False,
) -> Path:
    """Turn captured raw PNG frames into a silky 1920x1080 30fps H.264 clip with smooth zoom & overlay."""
    in_fps = max(frame_count / max(duration_s, 0.1), 1.0)
    total_frames = max(int(round(duration_s * FPS)), 1)

    # Smooth continuous 30fps animated Ken Burns zoom via scale+crop evaluated per frame `t`
    zoom_expr = f"{zoom_from:.4f}+({zoom_to - zoom_from:.4f})*min(t/{duration_s:.3f},1)"
    base_scale = (
        f"fps={FPS},"
        + ("tblend=all_mode=average:all_opacity=0.45," if blend_slowmo else "")
        + f"scale=w='trunc(1920*({zoom_expr})/2)*2':h='trunc(1080*({zoom_expr})/2)*2':eval=frame:flags=lanczos,"
        + "crop=1920:1080:(iw-1920)/2:(ih-1080)/2"
    )

    fade_chain = ""
    if fade_in_s > 0.01:
        fade_chain += f",fade=t=in:st=0:d={fade_in_s:.3f}"
    if fade_out_s > 0.01:
        st = max(duration_s - fade_out_s, 0.0)
        fade_chain += f",fade=t=out:st={st:.3f}:d={fade_out_s:.3f}"

    cmd = [ffmpeg, "-y", "-framerate", f"{in_fps:.4f}", "-i", str(frame_dir / "f_%04d.png")]
    if overlay_png is not None:
        cmd += ["-loop", "1", "-t", f"{duration_s:.3f}", "-i", str(overlay_png)]
        ov = f"overlay=0:0:enable='{overlay_enable}'" if overlay_enable else "overlay=0:0"
        flt = f"[0:v]{base_scale}[bg];[bg][1:v]{ov}{fade_chain},setsar=1[v]"
    else:
        flt = f"[0:v]{base_scale}{fade_chain},setsar=1[v]"

    cmd += [
        "-filter_complex", flt,
        "-map", "[v]",
        "-frames:v", str(total_frames),
        "-r", str(FPS),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "17",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    return out_mp4


def _encode_still_card_to_clip(
    ffmpeg: str,
    card_png: Path,
    duration_s: float,
    out_mp4: Path,
    zoom_from: float = 1.0,
    zoom_to: float = 1.05,
    fade_in_s: float = 0.08,
    fade_out_s: float = 0.08,
) -> Path:
    total_frames = max(int(round(duration_s * FPS)), 1)
    zoom_expr = f"{zoom_from:.4f}+({zoom_to - zoom_from:.4f})*min(t/{duration_s:.3f},1)"
    fades = ""
    if fade_in_s > 0.01:
        fades += f",fade=t=in:st=0:d={fade_in_s:.3f}"
    if fade_out_s > 0.01:
        fades += f",fade=t=out:st={max(duration_s - fade_out_s, 0.0):.3f}:d={fade_out_s:.3f}"

    flt = (
        f"[0:v]fps={FPS},"
        f"scale=w='trunc(1920*({zoom_expr})/2)*2':h='trunc(1080*({zoom_expr})/2)*2':eval=frame:flags=lanczos,"
        f"crop=1920:1080:(iw-1920)/2:(ih-1080)/2{fades},setsar=1[v]"
    )
    cmd = [
        ffmpeg, "-y",
        "-loop", "1", "-t", f"{duration_s:.3f}", "-i", str(card_png),
        "-filter_complex", flt,
        "-map", "[v]",
        "-frames:v", str(total_frames),
        "-r", str(FPS),
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "17",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    return out_mp4


def _probe_duration(ffmpeg: str, audio_path: Path) -> float:
    proc = subprocess.run([ffmpeg, "-hide_banner", "-i", str(audio_path)], capture_output=True, text=True)
    m = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", proc.stderr)
    if not m:
        return 1.5
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))


# ============================================================================
# Live Playwright Capture of All 12 Shots Across All 9 Apps
# ============================================================================

def capture_all_live_clips(ffmpeg: str, base_url: str, shots_dir: Path, ov_dir: Path) -> List[Tuple[str, Path, float]]:
    """Drive real Boredroom UI interactions in Chromium and encode every trailer shot."""
    clips: List[Tuple[str, Path, float]] = []

    def dismiss_toasts(page: Page) -> None:
        for _ in range(3):
            pill = page.locator(".br-toast-pill").first
            if pill.count() > 0:
                try:
                    pill.click(timeout=250)
                    page.wait_for_timeout(40)
                except Exception:
                    break
            else:
                break

    def switch_route(page: Page, app_slug: str) -> None:
        dismiss_toasts(page)
        target_hash = f"#/{app_slug}" if app_slug else "#/"
        page.evaluate("(h) => { window.location.hash = h; }", target_hash)
        if not app_slug:
            page.wait_for_selector(".br-home", timeout=10000)
        else:
            page.wait_for_selector(f".br-independent-app[data-app='{app_slug}']", timeout=10000)
        page.wait_for_timeout(240)
        dismiss_toasts(page)

    def ensure_theme(page: Page, want_dark: bool) -> None:
        cur = page.evaluate("document.documentElement.getAttribute('data-theme')")
        is_dark = cur == "dark"
        if is_dark != want_dark:
            page.keyboard.press("Control+Shift+L")
            page.wait_for_timeout(160)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=get_chromium_exe(), headless=True)
        context = browser.new_context(viewport={"width": CAP_W, "height": CAP_H}, device_scale_factor=1)
        page = context.new_page()
        cdp = context.new_cdp_session(page)

        page.goto(base_url, wait_until="networkidle")
        page.wait_for_selector(".br-home", timeout=20000)
        page.wait_for_timeout(350)
        ensure_theme(page, want_dark=False)

        # Opt-in sample workspace once on Launchpad so all 9 showcase shots have rich demo data
        sample_link = page.locator("button.br-inline-link", has_text="explore with sample files").first
        if sample_link.count() > 0:
            sample_link.click()
            page.wait_for_timeout(450)
            dismiss_toasts(page)

        # ------------------------------------------------------------------
        # SHOT 1 (0.00-2.40s): OVERBOOK — Triple-Booked Tuesday Crisis
        # ------------------------------------------------------------------
        print("[Shot 1/16] Overbook — Triple-booked Tuesday conflict...")
        switch_route(page, "overbook")
        page.wait_for_timeout(240)
        # Scroll week grid so Tuesday 14:00 3x conflict sits cleanly centered above the nameplate
        page.evaluate("() => { const el = document.querySelector('.ob-time-scroll'); if (el) el.scrollTop = 210; }")
        page.wait_for_timeout(120)
        d1 = shots_dir / "s01_overbook"
        d1.mkdir(parents=True, exist_ok=True)
        idx = 0
        for i in range(18):
            page.mouse.move(520 + i * 24, 210 + math.sin(i * 0.4) * 20)
            page.wait_for_timeout(35)
            _snap_cdp(cdp, d1 / f"f_{idx:04d}.png")
            idx += 1
        ov1 = render_nameplate_overlay(
            ov_dir / "ov01_overbook.png",
            eyebrow="OVERBOOK  ·  CALENDAR",
            title="TUESDAY. 2:00 PM.",
            subline="3× Overbooked. Time to master astral projection.",
            accent_rgb=(217, 119, 6),
        )
        clips.append((
            "s01_overbook",
            _encode_sequence_to_clip(
                ffmpeg, d1, idx, 2.40, shots_dir / "s01_overbook.mp4",
                overlay_png=ov1, zoom_from=1.0, zoom_to=1.07, fade_in_s=0.28,
            ),
            2.40,
        ))

        # ------------------------------------------------------------------
        # SHOT 2 (2.40-5.00s): REPLYALL — Dramatic Safeguard Modal + Scratch
        # ------------------------------------------------------------------
        print("[Shot 2/16] ReplyAll — Dramatic Reply All safeguard modal...")
        switch_route(page, "replyall")
        page.wait_for_timeout(250)
        d2 = shots_dir / "s02_replyall"
        d2.mkdir(parents=True, exist_ok=True)
        idx = 0
        ra_btn = page.locator(".ra-reader button", has_text="Reply All").first
        box = ra_btn.bounding_box()
        for i in range(8):
            if box:
                tx = box["x"] + box["width"] * 0.5
                ty = box["y"] + box["height"] * 0.5
                page.mouse.move(tx - 160 + i * 22, ty + 60 - i * 8)
            page.wait_for_timeout(35)
            _snap_cdp(cdp, d2 / f"f_{idx:04d}.png")
            idx += 1
        ra_btn.click()
        page.wait_for_timeout(140)
        idx = _capture_burst(cdp, d2, idx, 18, lambda _: page.wait_for_timeout(35))
        page.keyboard.press("Escape")
        page.wait_for_timeout(120)

        ov2 = render_nameplate_overlay(
            ov_dir / "ov02_replyall.png",
            eyebrow="REPLYALL  ·  EMAIL",
            title="HR RISK: CRITICAL",
            subline="1,412 coworkers. One accidental click.",
            accent_rgb=(225, 29, 72),
        )
        clips.append((
            "s02_replyall",
            _encode_sequence_to_clip(
                ffmpeg, d2, idx, 2.60, shots_dir / "s02_replyall.mp4",
                overlay_png=ov2, overlay_enable="between(t,0.75,2.60)",
                zoom_from=1.0, zoom_to=1.06,
            ),
            2.60,
        ))

        # ------------------------------------------------------------------
        # SHOT 3 (5.00-7.20s): SUITE REVEAL — Launchpad Home Light -> Dark Snap
        # ------------------------------------------------------------------
        print("[Shot 3/16] Suite Reveal — Apple/Notion Launchpad Light to Dark Mode snap...")
        switch_route(page, "")
        ensure_theme(page, want_dark=False)
        page.wait_for_timeout(180)
        d3 = shots_dir / "s03_reveal"
        d3.mkdir(parents=True, exist_ok=True)
        idx = 0
        idx = _capture_burst(cdp, d3, idx, 6, lambda _: page.wait_for_timeout(25))
        ensure_theme(page, want_dark=True)
        idx = _capture_burst(cdp, d3, idx, 16, lambda _: page.wait_for_timeout(30))

        ov3 = render_suite_reveal_overlay(ov_dir / "ov03_suite_reveal.png")
        clips.append((
            "s03_reveal",
            _encode_sequence_to_clip(
                ffmpeg, d3, idx, 2.20, shots_dir / "s03_reveal.mp4",
                overlay_png=ov3, overlay_enable="between(t,0.45,2.20)",
                zoom_from=1.0, zoom_to=1.06,
            ),
            2.20,
        ))

        # ------------------------------------------------------------------
        # SHOT 4 (7.20-9.00s): FAKE CRITIC QUOTE #1
        # ------------------------------------------------------------------
        print("[Shot 4/16] Fake Critic Quote #1...")
        c4 = render_critic_quote_card(
            ov_dir / "card04_quote1.png",
            quote='"I wept at the pivot table."',
            attribution="Quarterly Synergy Weekly",
            accent_rgb=(245, 158, 11),
        )
        clips.append((
            "s04_quote1",
            _encode_still_card_to_clip(ffmpeg, c4, 1.80, shots_dir / "s04_quote1.mp4", 1.0, 1.06, 0.08, 0.08),
            1.80,
        ))

        # ------------------------------------------------------------------
        # SHOT 5 (9.00-12.00s): CELLMATE — Formula =MEANING() -> 42 + Live SVG Chart
        # ------------------------------------------------------------------
        print("[Shot 5/16] Cellmate — Live formula evaluation + SVG chart...")
        switch_route(page, "cellmate")
        ensure_theme(page, want_dark=True)
        page.wait_for_timeout(260)
        d5 = shots_dir / "s05_cellmate_hero"
        d5.mkdir(parents=True, exist_ok=True)
        idx = 0

        target_cell = page.locator(".cm-cell[data-cell='B12']").first
        target_cell.click()
        page.wait_for_timeout(80)
        f_input = page.locator(".cm-formula-input").first
        f_input.click()
        f_input.fill("")
        _snap_cdp(cdp, d5 / f"f_{idx:04d}.png")
        idx += 1

        for ch in "=MEANING()":
            f_input.type(ch, delay=10)
            _snap_cdp(cdp, d5 / f"f_{idx:04d}.png")
            idx += 1
        f_input.press("Enter")
        page.wait_for_timeout(120)
        idx = _capture_burst(cdp, d5, idx, 5, lambda _: page.wait_for_timeout(30))

        # Open Live SVG Charts drawer
        page.locator("button[title='Live SVG Charts']").first.click()
        page.wait_for_timeout(180)
        idx = _capture_burst(cdp, d5, idx, 14, lambda _: page.wait_for_timeout(35))

        ov5 = render_nameplate_overlay(
            ov_dir / "ov05_cellmate.png",
            eyebrow="CELLMATE  ·  SPREADSHEETS",
            title="CELLMATE",
            subline="76+ native Rust formulas & live SVG charts.",
            accent_rgb=(16, 185, 129),
        )
        clips.append((
            "s05_cellmate_hero",
            _encode_sequence_to_clip(
                ffmpeg, d5, idx, 3.00, shots_dir / "s05_cellmate_hero.mp4",
                overlay_png=ov5, zoom_from=1.0, zoom_to=1.05,
            ),
            3.00,
        ))

        # ------------------------------------------------------------------
        # SHOT 6 (12.00-16.00s): CLIMAX — Cellmate =CONFETTI() 0.4x SLOW-MO!
        # ------------------------------------------------------------------
        print("[Shot 6/16] Cellmate =CONFETTI() — Capturing real Canvas2D slow-mo explosion...")
        d6 = shots_dir / "s06_confetti_slowmo"
        d6.mkdir(parents=True, exist_ok=True)
        idx = 0

        target_cell2 = page.locator(".cm-cell[data-cell='B13']").first
        target_cell2.click()
        page.wait_for_timeout(60)
        f_input.click()
        f_input.fill("=CONFETTI()")
        _snap_cdp(cdp, d6 / f"f_{idx:04d}.png")
        idx += 1
        _snap_cdp(cdp, d6 / f"f_{idx:04d}.png")
        idx += 1

        f_input.press("Enter")
        for _ in range(46):
            _snap_cdp(cdp, d6 / f"f_{idx:04d}.png")
            idx += 1
            page.wait_for_timeout(12)

        ov6 = render_nameplate_overlay(
            ov_dir / "ov06_confetti.png",
            eyebrow="PURE WEBASSEMBLY  ·  0.4× SLOW-MOTION",
            title="=CONFETTI()",
            subline="★ Celebrated!  Running natively at 60 FPS.",
            accent_rgb=(245, 158, 11),
            position="bottom-center",
        )
        clips.append((
            "s06_confetti_slowmo",
            _encode_sequence_to_clip(
                ffmpeg, d6, idx, 4.00, shots_dir / "s06_confetti_slowmo.mp4",
                overlay_png=ov6, zoom_from=1.0, zoom_to=1.09, blend_slowmo=True,
            ),
            4.00,
        ))

        page.wait_for_timeout(900)

        # ------------------------------------------------------------------
        # SHOT 7a (16.00-17.10s): MONTAGE — TYPO (Apple Pages WYSIWYG + `/` Slash Menu)
        # ------------------------------------------------------------------
        print("[Shot 7/16] Montage — Typo WYSIWYG & Slash Menu...")
        switch_route(page, "typo")
        ensure_theme(page, want_dark=False)
        page.wait_for_timeout(220)
        d7a = shots_dir / "s07a_typo"
        d7a.mkdir(parents=True, exist_ok=True)
        idx = 0
        idx = _capture_burst(cdp, d7a, idx, 4, lambda _: page.wait_for_timeout(25))
        # Open crisp Notion-style `/` Slash Command menu directly via the block gutter `+` button
        gutter_add = page.locator(".typo-gutter-btn", has_text="+").nth(1)
        if gutter_add.count() == 0:
            gutter_add = page.locator(".typo-gutter-btn").first
        gutter_add.click(force=True)
        page.wait_for_timeout(140)
        idx = _capture_burst(cdp, d7a, idx, 10, lambda _: page.wait_for_timeout(25))
        page.keyboard.press("Escape")

        ov7a = render_nameplate_overlay(
            ov_dir / "ov07a_typo.png",
            eyebrow="DOCUMENTS",
            title="TYPO",
            subline="Draft first, apologize later.",
            accent_rgb=(0, 113, 227),
        )
        clips.append((
            "s07a_typo",
            _encode_sequence_to_clip(
                ffmpeg, d7a, idx, 1.10, shots_dir / "s07a_typo.mp4",
                overlay_png=ov7a, zoom_from=1.0, zoom_to=1.06,
            ),
            1.10,
        ))

        # ------------------------------------------------------------------
        # SHOT 7b (17.10-18.30s): MONTAGE — SLIDEWAYS (Keynote Play + Red Laser!)
        # ------------------------------------------------------------------
        print("[Shot 8/16] Montage — Slideways Presenter Mode + Laser Pointer...")
        switch_route(page, "slideways")
        page.wait_for_timeout(220)
        page.locator("button[title='Play presentation']").first.click()
        page.wait_for_timeout(180)
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(200)
        page.keyboard.press("l")
        page.wait_for_timeout(80)

        d7b = shots_dir / "s07b_slideways"
        d7b.mkdir(parents=True, exist_ok=True)
        idx = 0
        for i in range(18):
            u = i / 17.0
            lx = 340 + 760 * u
            ly = 360 + math.sin(u * math.pi * 2.0) * 140
            page.mouse.move(lx, ly)
            page.wait_for_timeout(22)
            _snap_cdp(cdp, d7b / f"f_{idx:04d}.png")
            idx += 1
        page.keyboard.press("Escape")
        page.wait_for_timeout(150)

        ov7b = render_nameplate_overlay(
            ov_dir / "ov07b_slideways.png",
            eyebrow="PRESENTATIONS",
            title="SLIDEWAYS",
            subline="Three bullet points. Forty-five-minute epic.",
            accent_rgb=(139, 92, 246),
        )
        clips.append((
            "s07b_slideways",
            _encode_sequence_to_clip(
                ffmpeg, d7b, idx, 1.20, shots_dir / "s07b_slideways.mp4",
                overlay_png=ov7b, zoom_from=1.0, zoom_to=1.05,
            ),
            1.20,
        ))

        # ------------------------------------------------------------------
        # SHOT 7c (18.30-19.40s): MONTAGE — NAPKIN (Live Freehand Sketch Canvas!)
        # ------------------------------------------------------------------
        print("[Shot 9/16] Montage — Napkin live freehand sketch...")
        switch_route(page, "napkin")
        ensure_theme(page, want_dark=False)
        page.wait_for_timeout(220)
        d7c = shots_dir / "s07c_napkin"
        d7c.mkdir(parents=True, exist_ok=True)
        idx = 0

        canvas = page.locator(".br-app-viewport canvas").first
        if canvas.count() == 0:
            page.locator(".br-app-header button", has_text="Sketch").first.click()
            page.wait_for_timeout(160)
            canvas = page.locator(".br-app-viewport canvas").first
        canvas.scroll_into_view_if_needed()
        page.wait_for_timeout(120)
        cbox = canvas.bounding_box()
        _snap_cdp(cdp, d7c / f"f_{idx:04d}.png")
        idx += 1

        if cbox:
            pts = [
                (0.10, 0.78), (0.22, 0.68), (0.34, 0.72), (0.48, 0.48),
                (0.60, 0.52), (0.74, 0.25), (0.86, 0.16),
            ]
            sx, sy = cbox["x"] + cbox["width"] * pts[0][0], cbox["y"] + cbox["height"] * pts[0][1]
            page.mouse.move(sx, sy)
            page.mouse.down()
            for px, py in pts[1:]:
                tx, ty = cbox["x"] + cbox["width"] * px, cbox["y"] + cbox["height"] * py
                page.mouse.move(tx, ty, steps=3)
                _snap_cdp(cdp, d7c / f"f_{idx:04d}.png")
                idx += 1
            page.mouse.up()
            ax, ay = cbox["x"] + cbox["width"] * 0.86, cbox["y"] + cbox["height"] * 0.16
            page.mouse.move(cbox["x"] + cbox["width"] * 0.79, cbox["y"] + cbox["height"] * 0.16)
            page.mouse.down()
            page.mouse.move(ax, ay, steps=2)
            _snap_cdp(cdp, d7c / f"f_{idx:04d}.png")
            idx += 1
            page.mouse.move(cbox["x"] + cbox["width"] * 0.85, cbox["y"] + cbox["height"] * 0.28, steps=2)
            page.mouse.up()
            idx = _capture_burst(cdp, d7c, idx, 5, lambda _: page.wait_for_timeout(25))

        ov7c = render_nameplate_overlay(
            ov_dir / "ov07c_napkin.png",
            eyebrow="NOTES & SKETCHES",
            title="NAPKIN",
            subline="Where half-baked genius survives past lunch.",
            accent_rgb=(217, 119, 6),
        )
        clips.append((
            "s07c_napkin",
            _encode_sequence_to_clip(
                ffmpeg, d7c, idx, 1.10, shots_dir / "s07c_napkin.mp4",
                overlay_png=ov7c, zoom_from=1.0, zoom_to=1.06,
            ),
            1.10,
        ))

        # ------------------------------------------------------------------
        # SHOT 7d (19.40-20.60s): MONTAGE — REDTAPE (Simulate Crowd + SVG Bars!)
        # ------------------------------------------------------------------
        print("[Shot 10/16] Montage — RedTape live SVG analytics...")
        switch_route(page, "redtape")
        ensure_theme(page, want_dark=True)
        page.wait_for_timeout(200)
        page.locator(".br-segmented-btn", has_text="Responses").first.click()
        page.wait_for_timeout(200)
        d7d = shots_dir / "s07d_redtape"
        d7d.mkdir(parents=True, exist_ok=True)
        idx = 0
        idx = _capture_burst(cdp, d7d, idx, 5, lambda _: page.wait_for_timeout(25))
        sim_btn = page.locator(".br-app-viewport button", has_text="Simulate Crowd").first
        sim_btn.click()
        page.wait_for_timeout(120)
        idx = _capture_burst(cdp, d7d, idx, 5, lambda _: page.wait_for_timeout(25))
        sim_btn.click()
        page.wait_for_timeout(120)
        idx = _capture_burst(cdp, d7d, idx, 6, lambda _: page.wait_for_timeout(25))

        ov7d = render_nameplate_overlay(
            ov_dir / "ov07d_redtape.png",
            eyebrow="FORMS & ANALYTICS",
            title="REDTAPE",
            subline="Mandatory questionnaires. Soothing rounded corners.",
            accent_rgb=(236, 72, 153),
        )
        clips.append((
            "s07d_redtape",
            _encode_sequence_to_clip(
                ffmpeg, d7d, idx, 1.20, shots_dir / "s07d_redtape.mp4",
                overlay_png=ov7d, zoom_from=1.0, zoom_to=1.06,
            ),
            1.20,
        ))

        # ------------------------------------------------------------------
        # SHOT 7e (20.60-21.70s): MONTAGE — HOARD (Finder Grid + PDF Inspector)
        # ------------------------------------------------------------------
        print("[Shot 11/16] Montage — Hoard Finder drive + PDF preview inspector...")
        switch_route(page, "hoard")
        ensure_theme(page, want_dark=False)
        page.wait_for_timeout(220)
        d7e = shots_dir / "s07e_hoard"
        d7e.mkdir(parents=True, exist_ok=True)
        idx = 0
        idx = _capture_burst(cdp, d7e, idx, 4, lambda _: page.wait_for_timeout(25))
        # Open Finder Inspector Drawer on the Handbook PDF card
        pdf_insp = page.locator(".hrd-card", has_text="Boredroom_Employee_Handbook").locator("button[aria-label='Inspect file']").first
        pdf_insp.click()
        page.wait_for_timeout(200)
        idx = _capture_burst(cdp, d7e, idx, 10, lambda _: page.wait_for_timeout(25))

        ov7e = render_nameplate_overlay(
            ov_dir / "ov07e_hoard.png",
            eyebrow="FILE STORAGE & VERSIONS",
            title="HOARD",
            subline="Save everything. Delete nothing. We won't judge.",
            accent_rgb=(14, 165, 233),
        )
        clips.append((
            "s07e_hoard",
            _encode_sequence_to_clip(
                ffmpeg, d7e, idx, 1.10, shots_dir / "s07e_hoard.mp4",
                overlay_png=ov7e, zoom_from=1.0, zoom_to=1.06,
            ),
            1.10,
        ))

        # ------------------------------------------------------------------
        # SHOT 7f (21.70-23.00s): MONTAGE — SQUINT (Dark Ink + Synergy Search + 400% Squint!)
        # ------------------------------------------------------------------
        print("[Shot 12/16] Montage — Squint pure-Rust PDF + 400% Squint Mode...")
        switch_route(page, "squint")
        ensure_theme(page, want_dark=True)
        page.wait_for_timeout(280)
        d7f = shots_dir / "s07f_squint"
        d7f.mkdir(parents=True, exist_ok=True)
        idx = 0

        # Open Apple Preview Find bar & search "Synergy"
        page.locator("button[aria-label='Find in document']").first.click()
        page.wait_for_timeout(100)
        sq_search = page.locator("input[aria-label='Find in PDF']").first
        sq_search.fill("Synergy")
        page.wait_for_timeout(160)
        idx = _capture_burst(cdp, d7f, idx, 6, lambda _: page.wait_for_timeout(25))

        # SNAP into 400% Squint Mode!
        zoom_400 = page.locator("button[title='Toggle 400% Squint zoom']").first
        zoom_400.click()
        page.wait_for_timeout(180)
        idx = _capture_burst(cdp, d7f, idx, 10, lambda _: page.wait_for_timeout(25))
        zoom_400.click()
        page.wait_for_timeout(80)

        ov7f = render_nameplate_overlay(
            ov_dir / "ov07f_squint.png",
            eyebrow="PURE-RUST PDF VIEWER",
            title="SQUINT",
            subline="Pinch, zoom 400%, pretend you read page 47.",
            accent_rgb=(225, 29, 72),
        )
        clips.append((
            "s07f_squint",
            _encode_sequence_to_clip(
                ffmpeg, d7f, idx, 1.30, shots_dir / "s07f_squint.mp4",
                overlay_png=ov7f, zoom_from=1.0, zoom_to=1.07,
            ),
            1.30,
        ))

        # ------------------------------------------------------------------
        # SHOT 7g (23.00-24.00s): POWER TOOLS — Ctrl+K Command Palette + Automation Studio
        # ------------------------------------------------------------------
        print("[Shot 13/16] Power Tools — Ctrl+K Command Palette & Automation Studio...")
        ensure_theme(page, want_dark=True)
        d7g = shots_dir / "s07g_power"
        d7g.mkdir(parents=True, exist_ok=True)
        idx = 0
        page.keyboard.press("Control+k")
        page.wait_for_timeout(160)
        idx = _capture_burst(cdp, d7g, idx, 6, lambda _: page.wait_for_timeout(25))
        page.keyboard.press("Escape")
        page.wait_for_timeout(80)
        page.keyboard.press("Control+Shift+M")
        page.wait_for_timeout(180)
        idx = _capture_burst(cdp, d7g, idx, 8, lambda _: page.wait_for_timeout(25))

        ov7g = render_nameplate_overlay(
            ov_dir / "ov07g_power.png",
            eyebrow="POWER TOOLS",
            title="TOTAL CONTROL",
            subline="Cmd+K Command Palette  ·  Native Rust Macro DSL.",
            accent_rgb=(0, 113, 227),
        )
        clips.append((
            "s07g_power",
            _encode_sequence_to_clip(
                ffmpeg, d7g, idx, 1.00, shots_dir / "s07g_power.mp4",
                overlay_png=ov7g, zoom_from=1.0, zoom_to=1.06,
            ),
            1.00,
        ))

        # ------------------------------------------------------------------
        # SHOT 8 (24.00-25.40s): FAKE CRITIC QUOTE #2
        # ------------------------------------------------------------------
        print("[Shot 14/16] Fake Critic Quote #2...")
        c8 = render_critic_quote_card(
            ov_dir / "card08_quote2.png",
            quote="\"Still won't prevent a 4:55 PM Friday sync.\"",
            attribution="Accounting Monthly",
            accent_rgb=(59, 130, 246),
        )
        clips.append((
            "s08_quote2",
            _encode_still_card_to_clip(ffmpeg, c8, 1.40, shots_dir / "s08_quote2.mp4", 1.0, 1.06, 0.06, 0.06),
            1.40,
        ))

        # ------------------------------------------------------------------
        # SHOT 9 (25.40-28.20s): GRAND FINALE — Live Confetti + BOREDROOM Lockup!
        # ------------------------------------------------------------------
        print("[Shot 15/16] Grand Finale — Live Dark Mode Confetti + BOREDROOM Lockup...")
        page.keyboard.press("Control+Shift+M")
        page.wait_for_timeout(120)
        switch_route(page, "")
        ensure_theme(page, want_dark=True)
        page.wait_for_timeout(160)

        page.keyboard.press("Control+k")
        page.wait_for_selector(".br-palette-input", timeout=3000)
        pal_in = page.locator(".br-palette-input")
        pal_in.fill("Confetti")
        page.wait_for_timeout(120)
        pal_in.press("Enter")
        page.wait_for_timeout(40)

        d9 = shots_dir / "s09_finale"
        d9.mkdir(parents=True, exist_ok=True)
        idx = 0
        for _ in range(38):
            _snap_cdp(cdp, d9 / f"f_{idx:04d}.png")
            idx += 1
            page.wait_for_timeout(16)

        ov9 = render_finale_lockup_overlay(ov_dir / "ov09_finale.png")
        clips.append((
            "s09_finale",
            _encode_sequence_to_clip(
                ffmpeg, d9, idx, 2.80, shots_dir / "s09_finale.mp4",
                overlay_png=ov9, zoom_from=1.0, zoom_to=1.05,
                fade_out_s=0.18, blend_slowmo=True,
            ),
            2.80,
        ))

        # ------------------------------------------------------------------
        # SHOT 10 (28.20-30.00s): FINAL DEADPAN PUNCHLINE CARD
        # ------------------------------------------------------------------
        print("[Shot 16/16] Final Deadpan Punchline Card...")
        c10 = render_punchline_card(ov_dir / "card10_punchline.png")
        clips.append((
            "s10_punchline",
            _encode_still_card_to_clip(ffmpeg, c10, 1.80, shots_dir / "s10_punchline.mp4", 1.0, 1.03, 0.14, 0.22),
            1.80,
        ))

        browser.close()

    return clips


# ============================================================================
# Voiceover Synthesis + Master Audio Mix (48 kHz Stereo)
# ============================================================================

# (id, start_sec, max_dur_sec, voice_rate, voice_pitch, text)
VOICE_CUES: Sequence[Tuple[str, float, float, str, str, str]] = [
    ("v01_world", 0.12, 2.25, "+0%", "-7Hz", "In a world of triple-booked Tuesdays..."),
    ("v02_hr", 2.50, 1.90, "-1%", "-6Hz", "and one click from an HR meeting."),
    ("v03_rises", 5.15, 1.90, "-4%", "-8Hz", "One Rust suite rises."),
    ("v04_journey", 9.08, 2.85, "-2%", "-7Hz", "Witness the hero's journey... of a spreadsheet."),
    ("v05_wasm", 12.40, 3.45, "-1%", "-6Hz", "Native Rust, at sixty frames per second."),
    ("v06_typo", 16.12, 0.90, "+2%", "-5Hz", "Typo."),
    ("v07_slideways", 17.18, 1.05, "+2%", "-5Hz", "Slideways."),
    ("v08_napkin", 18.38, 0.90, "+2%", "-5Hz", "Napkin."),
    ("v09_redtape", 19.48, 1.05, "+2%", "-5Hz", "RedTape."),
    ("v10_hoard", 20.68, 0.90, "+2%", "-5Hz", "Hoard."),
    ("v11_squint", 21.78, 1.15, "+0%", "-6Hz", "And Squint."),
    ("v12_control", 23.06, 0.90, "+4%", "-7Hz", "Total control."),
    ("v13_finale", 25.44, 2.50, "-2%", "-7Hz", "Boredroom. Look wildly productive."),
    ("v14_printers", 28.34, 1.56, "-2%", "-5Hz", "Zero printers were harmed."),
]


def build_master_audio(ffmpeg: str, audio_dir: Path, total_duration: float) -> Path:
    """Synthesize all voiceover cues + SFX library and mix into a mastered 48kHz stereo WAV."""
    sfx_dir = audio_dir / "sfx"
    vo_dir = audio_dir / "vo"
    vo_dir.mkdir(parents=True, exist_ok=True)
    sfx_paths = generate_all_sfx(sfx_dir)

    inputs: List[str] = []
    chains: List[str] = []
    mix_labels: List[str] = []
    in_idx = 0

    def add_input(path: Path) -> int:
        nonlocal in_idx
        inputs.extend(["-i", str(path)])
        cur = in_idx
        in_idx += 1
        return cur

    # 1. Synthesize, silence-trim, and place every voiceover cue with broadcast trailer mastering
    print("Synthesizing & silence-trimming cinematic deadpan voiceover lines via edge-tts...")
    for vid, start_s, max_dur, rate, pitch, text in VOICE_CUES:
        mp3 = synthesize_voice(text, vo_dir / f"{vid}.mp3", voice="en-US-ChristopherNeural", rate=rate, pitch=pitch)
        trimmed_wav = vo_dir / f"{vid}_trim.wav"
        # Strip edge-tts leading/trailing silence padding so durations & tempo are 100% accurate
        subprocess.run(
            [
                ffmpeg, "-y", "-i", str(mp3),
                "-af",
                "aformat=sample_rates=48000:channel_layouts=stereo,"
                "silenceremove=start_periods=1:start_silence=0.02:start_threshold=-42dB,"
                "areverse,"
                "silenceremove=start_periods=1:start_silence=0.03:start_threshold=-42dB,"
                "areverse",
                "-c:a", "pcm_s16le",
                str(trimmed_wav),
            ],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        dur = _probe_duration(ffmpeg, trimmed_wav)
        tempo = 1.0
        if dur > max_dur and max_dur > 0.2:
            tempo = min(max(dur / max_dur, 1.0), 1.18)
        eff_end = start_s + (dur / tempo)
        print(
            f"  VO {vid:14s} @ {start_s:5.2f}s->{eff_end:5.2f}s | trimmed={dur:.2f}s "
            f"(budget={max_dur:.2f}s, atempo={tempo:.2f}) | {text}"
        )

        idx = add_input(trimmed_wav)
        delay_ms = int(round(start_s * 1000))
        lbl = f"vo_{vid}"
        tempo_flt = f",atempo={tempo:.3f}" if tempo > 1.01 else ""
        # Broadcast cinema narrator EQ + gentle hall slap + crisp presence
        chains.append(
            f"[{idx}:a]aformat=sample_rates=48000:channel_layouts=stereo"
            f"{tempo_flt},"
            f"highpass=f=75,"
            f"equalizer=f=115:t=q:w=1.2:g=4.0,"
            f"equalizer=f=3200:t=q:w=1.4:g=2.5,"
            f"acompressor=threshold=-16dB:ratio=3:attack=8:release=120,"
            f"aecho=0.85:0.88:24:0.12,"
            f"volume=1.35,"
            f"adelay={delay_ms}|{delay_ms}[{lbl}]"
        )
        mix_labels.append(f"[{lbl}]")

    # 2. Place Hollywood SFX & musical hits tightly synced to exact shot timestamps
    # (sfx_key, start_sec, volume, trim_sec_or_None)
    sfx_timeline: Sequence[Tuple[str, float, float, float | None]] = [
        # Act I: Overbook tension + ReplyAll safeguard scratch
        ("riser", 0.00, 0.24, 2.35),
        ("heartbeat_tick", 0.25, 0.36, None),
        ("heartbeat_tick", 1.35, 0.38, None),
        ("whoosh_lr", 2.28, 0.42, None),
        ("record_scratch", 4.08, 0.68, None),
        ("sub_drop", 4.42, 0.55, 0.65),
        # Act II: Suite reveal BWAAAM + Quote #1
        ("bwaaam", 5.00, 0.72, 2.25),
        ("sub_drop", 7.20, 0.64, None),
        ("heartbeat_tick", 8.15, 0.44, None),
        # Act III: Cellmate riser -> Slow-Mo Confetti Explosion + BWAAAM!
        ("whoosh_rl", 8.88, 0.42, None),
        ("riser", 9.15, 0.30, 2.90),
        ("confetti_pop", 12.02, 0.72, None),
        ("bwaaam", 12.12, 0.66, 2.40),
        # Act IV: Rapid Montage Whooshes & Hits
        ("whoosh_lr", 15.92, 0.38, None),
        ("whoosh_rl", 17.02, 0.38, None),
        ("whoosh_lr", 18.22, 0.38, None),
        ("whoosh_rl", 19.32, 0.38, None),
        ("whoosh_lr", 20.52, 0.38, None),
        ("sub_drop", 21.72, 0.54, 1.15),
        ("riser", 22.95, 0.34, 1.05),
        # Quote #2
        ("heartbeat_tick", 24.04, 0.48, None),
        ("sub_drop", 24.08, 0.58, 1.25),
        # Act V: Grand Finale Heroic Chord + Confetti -> Beat of Silence -> Final Button!
        ("heroic_finale", 25.35, 0.56, 2.82),
        ("confetti_pop", 25.42, 0.58, None),
        ("heartbeat_tick", 29.78, 0.30, 0.22),
    ]

    for s_i, (key, start_s, vol, trim_s) in enumerate(sfx_timeline):
        idx = add_input(sfx_paths[key])
        delay_ms = int(round(start_s * 1000))
        lbl = f"sfx_{s_i}"
        trim_flt = f",atrim=0:{trim_s:.3f},afade=t=out:st={max(trim_s - 0.12, 0.0):.3f}:d=0.12" if trim_s else ""
        chains.append(
            f"[{idx}:a]aformat=sample_rates=48000:channel_layouts=stereo"
            f"{trim_flt},"
            f"volume={vol:.3f},"
            f"adelay={delay_ms}|{delay_ms}[{lbl}]"
        )
        mix_labels.append(f"[{lbl}]")

    master_wav = audio_dir / "master_mix.wav"
    n_inputs = len(mix_labels)
    # Note: amix with normalize=0 keeps our exact hand-crafted gain staging!
    filter_complex = ";".join(chains) + (
        f";{''.join(mix_labels)}amix=inputs={n_inputs}:duration=longest:normalize=0,"
        f"atrim=0:{total_duration:.3f},"
        f"alimiter=limit=0.94:level=disabled[aout]"
    )

    cmd = [
        ffmpeg, "-y",
        *inputs,
        "-filter_complex", filter_complex,
        "-map", "[aout]",
        "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le",
        str(master_wav),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    return master_wav


# ============================================================================
# Final Assembly & Mastering
# ============================================================================

def assemble_trailer(
    ffmpeg: str,
    clips: Sequence[Tuple[str, Path, float]],
    master_wav: Path,
    out_mp4: Path,
) -> Path:
    concat_file = WORK_DIR / "concat.txt"
    with concat_file.open("w", encoding="utf-8") as fh:
        for _name, clip_path, _dur in clips:
            fh.write(f"file '{clip_path.resolve()}'\n")

    total_dur = sum(d for _, _, d in clips)
    print(f"Mastering final {total_dur:.2f}s 1080p H.264/AAC blockbuster trailer -> {out_mp4}")

    cmd = [
        ffmpeg, "-y",
        "-f", "concat", "-safe", "0", "-i", str(concat_file),
        "-i", str(master_wav),
        "-map", "0:v:0",
        "-map", "1:a:0",
        "-t", f"{total_dur:.3f}",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-profile:v", "high", "-level", "4.1",
        "-preset", "medium", "-crf", "18", "-r", str(FPS),
        "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
        "-movflags", "+faststart",
        str(out_mp4),
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    return out_mp4


def main() -> None:
    t0 = time.time()
    if WORK_DIR.exists():
        shutil.rmtree(WORK_DIR)
    shots_dir = WORK_DIR / "shots"
    ov_dir = WORK_DIR / "overlays"
    audio_dir = WORK_DIR / "audio"
    shots_dir.mkdir(parents=True, exist_ok=True)
    ov_dir.mkdir(parents=True, exist_ok=True)
    audio_dir.mkdir(parents=True, exist_ok=True)

    ffmpeg = get_ffmpeg_exe()
    srv, port = start_dist_server()
    try:
        base_url = f"http://127.0.0.1:{port}/"
        clips = capture_all_live_clips(ffmpeg, base_url, shots_dir, ov_dir)
    finally:
        srv.shutdown()

    total_dur = sum(d for _, _, d in clips)
    print(f"Captured {len(clips)} clips totaling exactly {total_dur:.2f}s.")
    master_wav = build_master_audio(ffmpeg, audio_dir, total_dur)
    assemble_trailer(ffmpeg, clips, master_wav, OUT_MP4)

    probe = subprocess.run([ffmpeg, "-hide_banner", "-i", str(OUT_MP4)], capture_output=True, text=True)
    print(f"\nDONE in {time.time() - t0:.1f}s -> {OUT_MP4} ({OUT_MP4.stat().st_size:,} bytes)")
    for line in probe.stderr.splitlines():
        if "Duration:" in line or "Stream #" in line:
            print("  " + line.strip())


if __name__ == "__main__":
    main()
