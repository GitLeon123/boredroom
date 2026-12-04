"""Reusable media toolchain utilities for the Boredroom blockbuster trailer.

Provides discovery for the cached Playwright Chromium binary, `imageio-ffmpeg`
static FFmpeg binary, `edge-tts` voiceover synthesis, and Pillow RGBA title /
critic-quote overlay rendering.
"""

from __future__ import annotations

import asyncio
import glob
from pathlib import Path
from typing import Optional

import edge_tts
import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont

DEFAULT_FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
DEFAULT_FONT_REGULAR = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
DEFAULT_FONT_SERIF_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"
DEFAULT_FONT_MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"

CINEMATIC_VOICES = [
    "en-US-ChristopherNeural",
    "en-US-EricNeural",
    "en-GB-RyanNeural",
]


def get_ffmpeg_exe() -> str:
    """Return path to the static FFmpeg binary bundled by `imageio-ffmpeg`."""
    return imageio_ffmpeg.get_ffmpeg_exe()


def get_chromium_exe() -> Optional[str]:
    """Return the newest pre-installed Playwright Chromium binary in ~/.cache/ms-playwright."""
    cands = sorted(
        glob.glob("/home/leon/.cache/ms-playwright/chromium-*/chrome-linux*/chrome"),
        reverse=True,
    )
    return cands[0] if cands else None


def synthesize_voice(
    text: str,
    out_path: str | Path,
    voice: str = "en-US-ChristopherNeural",
    rate: str = "-4%",
    pitch: str = "-4Hz",
) -> Path:
    """Synthesize cinematic narration via `edge-tts` with automatic voice fallback."""
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    candidates = [voice] + [v for v in CINEMATIC_VOICES if v != voice]

    async def _run() -> Path:
        last_err: Optional[Exception] = None
        for v in candidates:
            try:
                comm = edge_tts.Communicate(text, voice=v, rate=rate, pitch=pitch)
                await comm.save(str(out))
                if out.exists() and out.stat().st_size > 256:
                    return out
            except Exception as exc:
                last_err = exc
        raise RuntimeError(f"All edge-tts voices failed: {last_err}")

    return asyncio.run(_run())


def render_overlay_card(
    out_path: str | Path,
    headline: str,
    subline: str = "",
    size: tuple[int, int] = (1920, 1080),
    accent_rgb: tuple[int, int, int] = (37, 99, 235),
    transparent_bg: bool = True,
) -> Path:
    """Render a crisp 1080p RGBA title or critic-quote overlay PNG using Pillow."""
    w, h = size
    bg = (0, 0, 0, 0) if transparent_bg else (10, 12, 18, 255)
    img = Image.new("RGBA", (w, h), bg)
    draw = ImageDraw.Draw(img)

    title_font = ImageFont.truetype(DEFAULT_FONT_BOLD, 74)
    sub_font = ImageFont.truetype(DEFAULT_FONT_REGULAR, 34)

    # Bottom cinematic translucent pill band when composited over live footage
    if transparent_bg:
        band_h = 220
        band_y = h - band_h - 56
        draw.rounded_rectangle(
            [(120, band_y), (w - 120, band_y + band_h)],
            radius=24,
            fill=(10, 14, 24, 212),
            outline=(*accent_rgb, 220),
            width=3,
        )
        draw.rectangle(
            [(156, band_y + 40), (166, band_y + band_h - 40)],
            fill=(*accent_rgb, 255),
        )
        draw.text((196, band_y + 42), headline, font=title_font, fill=(248, 250, 252, 255))
        if subline:
            draw.text((196, band_y + 134), subline, font=sub_font, fill=(148, 163, 184, 255))
    else:
        tb = draw.textbbox((0, 0), headline, font=title_font)
        tw = tb[2] - tb[0]
        draw.rectangle(
            [(w // 2 - 48, h // 2 - 96), (w // 2 + 48, h // 2 - 88)],
            fill=(*accent_rgb, 255),
        )
        draw.text(((w - tw) // 2, h // 2 - 64), headline, font=title_font, fill=(248, 250, 252, 255))
        if subline:
            sb = draw.textbbox((0, 0), subline, font=sub_font)
            sw = sb[2] - sb[0]
            draw.text(((w - sw) // 2, h // 2 + 34), subline, font=sub_font, fill=(148, 163, 184, 255))

    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, "PNG")
    return out
