"""Procedural Hollywood trailer SFX synthesizer (48 kHz 16-bit stereo WAV).

Generates punchy, wide-stereo, soft-limited sound effects using pure NumPy + stdlib `wave`:
- `bwaaam`: Iconic Inception-style detuned brass + sub impact hit
- `sub_drop`: Deep cinema sub-bass pitch drop
- `riser`: Sweeping harmonic + noise tension riser with accelerating pulse
- `whoosh`: Stereo-panned transition cut whoosh
- `heartbeat_tick`: Suspense double-thump heartbeat + metallic trailer tick
- `record_scratch`: Comedic vinyl needle scratch for deadpan comedic cuts
- `confetti_pop`: Cork/air-cannon pop + stereo celebratory sparkle chimes
- `heroic_finale`: Lush orchestral major-ninth finale chord with timpani boom & cymbal swell
"""

from __future__ import annotations

import math
import sys
import wave
from pathlib import Path
from typing import Dict

import numpy as np

SAMPLE_RATE = 48_000


def _soft_limit(stereo: np.ndarray, peak_db: float = -1.0) -> np.ndarray:
    """Soft-saturate transients and normalize cleanly to `peak_db` dBFS."""
    stereo = np.asarray(stereo, dtype=np.float64)
    if stereo.ndim == 1:
        stereo = np.stack([stereo, stereo], axis=1)
    # Remove DC offset
    stereo = stereo - np.mean(stereo, axis=0, keepdims=True)
    # Gentle analog soft-clipping
    stereo = np.tanh(stereo * 1.15)
    peak = float(np.max(np.abs(stereo))) if stereo.size else 0.0
    if peak > 1e-9:
        target = 10.0 ** (peak_db / 20.0)
        stereo = stereo * (target / peak)
    return stereo


def _apply_fades(stereo: np.ndarray, fade_in_s: float = 0.005, fade_out_s: float = 0.03) -> np.ndarray:
    n = stereo.shape[0]
    fi = min(int(fade_in_s * SAMPLE_RATE), n // 2)
    fo = min(int(fade_out_s * SAMPLE_RATE), n // 2)
    out = stereo.copy()
    if fi > 1:
        ramp = np.linspace(0.0, 1.0, fi)[:, None]
        out[:fi] *= ramp
    if fo > 1:
        ramp = np.linspace(1.0, 0.0, fo)[:, None]
        out[-fo:] *= ramp
    return out


def _simple_reverb(stereo: np.ndarray, wet: float = 0.28, decay: float = 0.45) -> np.ndarray:
    """Lightweight multi-tap stereo Schroeder-style early+late reflections."""
    n = stereo.shape[0]
    out = stereo.copy()
    taps_l = [0.023, 0.047, 0.083, 0.131, 0.197, 0.281]
    taps_r = [0.029, 0.053, 0.097, 0.149, 0.211, 0.307]
    for i, (dl, dr) in enumerate(zip(taps_l, taps_r)):
        gain = wet * (decay ** (i + 1))
        sl = int(dl * SAMPLE_RATE)
        sr = int(dr * SAMPLE_RATE)
        if sl < n:
            out[sl:, 0] += stereo[: n - sl, 0] * gain + stereo[: n - sl, 1] * (gain * 0.35)
        if sr < n:
            out[sr:, 1] += stereo[: n - sr, 1] * gain + stereo[: n - sr, 0] * (gain * 0.35)
    return out


def _lowpass_fft(signal: np.ndarray, cutoff_hz: float) -> np.ndarray:
    """Smooth zero-phase FFT lowpass filter."""
    n = signal.shape[0]
    freqs = np.fft.rfftfreq(n, d=1.0 / SAMPLE_RATE)
    # Smooth 4th-order Butterworth-like magnitude curve
    ratio = freqs / max(cutoff_hz, 20.0)
    resp = 1.0 / np.sqrt(1.0 + np.power(ratio, 8.0))
    spec = np.fft.rfft(signal, axis=0)
    if signal.ndim == 2:
        spec *= resp[:, None]
    else:
        spec *= resp
    return np.fft.irfft(spec, n=n, axis=0)


def _bandpass_fft(signal: np.ndarray, low_hz: float, high_hz: float) -> np.ndarray:
    n = signal.shape[0]
    freqs = np.fft.rfftfreq(n, d=1.0 / SAMPLE_RATE)
    hp = 1.0 / np.sqrt(1.0 + np.power(max(low_hz, 10.0) / np.maximum(freqs, 1.0), 6.0))
    lp = 1.0 / np.sqrt(1.0 + np.power(freqs / max(high_hz, low_hz + 20.0), 6.0))
    resp = hp * lp
    spec = np.fft.rfft(signal, axis=0)
    if signal.ndim == 2:
        spec *= resp[:, None]
    else:
        spec *= resp
    return np.fft.irfft(spec, n=n, axis=0)


def write_wav(path: str | Path, stereo: np.ndarray, sample_rate: int = SAMPLE_RATE) -> Path:
    """Write normalized 16-bit stereo PCM WAV file."""
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    norm = _soft_limit(stereo, peak_db=-1.0)
    pcm = np.clip(norm * 32767.0, -32768.0, 32767.0).astype(np.int16)
    with wave.open(str(p), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())
    return p


def synth_bwaaam(duration: float = 2.4, base_freq: float = 55.0) -> np.ndarray:
    """Iconic Hollywood trailer BWAAAM: detuned wide brass stack + cinema impact boom."""
    n = int(duration * SAMPLE_RATE)
    t = np.linspace(0.0, duration, n, endpoint=False)

    # Slight ominous downward pitch sag (57 Hz -> 53.5 Hz)
    freq_env = base_freq * (1.035 - 0.055 * (1.0 - np.exp(-t * 1.4)))
    phase = 2.0 * np.pi * np.cumsum(freq_env) / SAMPLE_RATE

    # Wide stereo brass chorus (left & right slightly detuned)
    detunes_l = [0.994, 1.000, 1.005, 1.996, 2.004]
    detunes_r = [0.996, 1.002, 1.007, 1.994, 2.006]

    brass_l = np.zeros(n)
    brass_r = np.zeros(n)

    # Dynamic harmonic richness: blooms hard then darkens slowly
    bright_env = np.exp(-t * 1.1) * (1.0 - np.exp(-t * 45.0))
    for h in range(1, 9):
        amp = (1.0 / (h ** 0.85)) * (1.0 if h <= 3 else (0.35 + 0.65 * bright_env))
        for d in detunes_l:
            brass_l += amp * np.sin(h * phase * d) / len(detunes_l)
        for d in detunes_r:
            brass_r += amp * np.sin(h * phase * d) / len(detunes_r)

    # Brass envelope: sharp dramatic swell + long thunderous decay
    env = (1.0 - np.exp(-t * 32.0)) * np.exp(-np.maximum(t - 0.25, 0.0) * 1.15)
    brass = np.stack([brass_l * env, brass_r * env], axis=1)
    brass = np.tanh(brass * 2.2) * 0.72
    brass = _lowpass_fft(brass, 1650.0)

    # Punchy sub-bass impact thud at t=0
    hit_freq = 40.0 + 115.0 * np.exp(-t * 22.0)
    hit_phase = 2.0 * np.pi * np.cumsum(hit_freq) / SAMPLE_RATE
    hit_env = np.exp(-t * 3.8)
    hit = np.sin(hit_phase) * hit_env * 0.95

    # Crisp metallic/air transient crack at t=0
    rng = np.random.default_rng(42)
    crack = rng.normal(0.0, 1.0, (n, 2)) * np.exp(-t * 26.0)[:, None] * 0.28
    crack = _bandpass_fft(crack, 300.0, 4200.0)

    mix = brass + hit[:, None] + crack
    mix = _simple_reverb(mix, wet=0.35, decay=0.52)
    return _apply_fades(mix, fade_in_s=0.003, fade_out_s=0.18)


def synth_sub_drop(duration: float = 1.6, start_hz: float = 128.0, end_hz: float = 32.0) -> np.ndarray:
    """Deep cinema sub-bass impact drop."""
    n = int(duration * SAMPLE_RATE)
    t = np.linspace(0.0, duration, n, endpoint=False)

    freq = end_hz + (start_hz - end_hz) * np.exp(-t * 4.5)
    phase = 2.0 * np.pi * np.cumsum(freq) / SAMPLE_RATE
    env = (1.0 - np.exp(-t * 140.0)) * np.exp(-t * 2.1)

    sub = (np.sin(phase) + 0.22 * np.sin(2.0 * phase)) * env
    rng = np.random.default_rng(7)
    punch = _lowpass_fft(rng.normal(0.0, 1.0, (n, 2)), 480.0) * np.exp(-t * 28.0)[:, None] * 0.35
    stereo = np.stack([sub, sub], axis=1) + punch
    stereo = _simple_reverb(stereo, wet=0.16, decay=0.35)
    return _apply_fades(stereo, fade_in_s=0.002, fade_out_s=0.14)


def synth_riser(duration: float = 3.0, start_hz: float = 70.0, end_hz: float = 1150.0) -> np.ndarray:
    """Escalating trailer tension riser with accelerating pulse & air sweep."""
    n = int(duration * SAMPLE_RATE)
    t = np.linspace(0.0, duration, n, endpoint=False)
    u = t / max(duration, 1e-3)

    # Exponential pitch climb
    freq = start_hz * ((end_hz / start_hz) ** (u ** 1.45))
    ph1 = 2.0 * np.pi * np.cumsum(freq) / SAMPLE_RATE
    ph2 = 2.0 * np.pi * np.cumsum(freq * 1.498) / SAMPLE_RATE  # power fifth
    ph3 = 2.0 * np.pi * np.cumsum(freq * 1.007) / SAMPLE_RATE  # stereo detune

    # Accelerating trailer pulse modulation (4 Hz -> 18 Hz)
    pulse_rate = 4.0 + 14.0 * (u ** 1.8)
    pulse = 0.65 + 0.35 * np.sin(2.0 * np.pi * np.cumsum(pulse_rate) / SAMPLE_RATE)

    swell = (u ** 1.7) * pulse
    synth_l = (np.sin(ph1) + 0.45 * np.sin(ph2) + 0.25 * np.sin(2.0 * ph1)) * swell
    synth_r = (np.sin(ph3) + 0.45 * np.sin(ph2 * 1.004) + 0.25 * np.sin(2.0 * ph3)) * swell

    # Sweeping white noise layer
    rng = np.random.default_rng(101)
    noise = rng.normal(0.0, 1.0, (n, 2))
    low_n = _bandpass_fft(noise, 180.0, 900.0) * ((1.0 - u) * (u ** 0.7))[:, None]
    mid_n = _bandpass_fft(noise, 700.0, 3200.0) * (u ** 1.6)[:, None]
    hi_n = _bandpass_fft(noise, 2400.0, 8800.0) * (u ** 2.8)[:, None]
    air = (low_n * 0.4 + mid_n * 0.55 + hi_n * 0.7) * 0.55

    stereo = np.stack([synth_l, synth_r], axis=1) * 0.65 + air
    stereo = _simple_reverb(stereo, wet=0.25, decay=0.45)
    return _apply_fades(stereo, fade_in_s=0.06, fade_out_s=0.015)


def synth_whoosh(duration: float = 0.55, pan_dir: float = 1.0) -> np.ndarray:
    """Fast stereo-panned trailer cut whoosh (`pan_dir`: +1 L->R, -1 R->L)."""
    n = int(duration * SAMPLE_RATE)
    t = np.linspace(0.0, duration, n, endpoint=False)
    u = t / max(duration, 1e-3)

    env = np.sin(np.pi * (u ** 0.82)) ** 1.6
    rng = np.random.default_rng(33)
    noise = rng.normal(0.0, 1.0, n)
    n_lo = _bandpass_fft(noise, 140.0, 750.0) * (1.0 - 0.5 * u)
    n_hi = _bandpass_fft(noise, 800.0, 4800.0) * (np.sin(np.pi * u) ** 1.4)
    body = np.sin(2.0 * np.pi * np.cumsum(90.0 + 180.0 * env) / SAMPLE_RATE) * env * 0.35

    mono = (n_lo * 0.65 + n_hi * 0.85 + body) * env
    pan = np.clip(0.5 + 0.42 * pan_dir * (2.0 * u - 1.0), 0.05, 0.95)
    stereo = np.stack([mono * np.sqrt(1.0 - pan), mono * np.sqrt(pan)], axis=1)
    return _apply_fades(stereo, fade_in_s=0.01, fade_out_s=0.025)


def synth_heartbeat_tick(duration: float = 0.68) -> np.ndarray:
    """Suspense trailer double-heartbeat + crisp metallic clock tick."""
    n = int(duration * SAMPLE_RATE)
    t = np.linspace(0.0, duration, n, endpoint=False)

    def thump(t_offset: float, amp: float) -> np.ndarray:
        dt = np.maximum(t - t_offset, 0.0)
        mask = (t >= t_offset).astype(np.float64)
        f = 42.0 + 48.0 * np.exp(-dt * 28.0)
        ph = 2.0 * np.pi * np.cumsum(f) / SAMPLE_RATE
        return mask * np.sin(ph) * np.exp(-dt * 12.5) * amp

    hb = thump(0.0, 0.95) + thump(0.18, 0.65)

    # Metallic trailer clock tick at t=0
    tick_env = np.exp(-t * 58.0)
    tick = (
        np.sin(2.0 * np.pi * 2850.0 * t) * 0.55
        + np.sin(2.0 * np.pi * 4920.0 * t) * 0.35
        + np.sin(2.0 * np.pi * 7310.0 * t) * 0.2
    ) * tick_env * 0.32

    stereo = np.stack([hb + tick * 0.9, hb + tick * 1.1], axis=1)
    stereo = _simple_reverb(stereo, wet=0.26, decay=0.4)
    return _apply_fades(stereo, fade_in_s=0.002, fade_out_s=0.04)


def synth_record_scratch(duration: float = 0.48) -> np.ndarray:
    """Comedic vinyl record scratch for freeze-frame / Boss-Is-Coming gag."""
    n = int(duration * SAMPLE_RATE)
    t = np.linspace(0.0, duration, n, endpoint=False)
    u = t / max(duration, 1e-3)

    # Non-linear vinyl scrub curve: quick zip forward -> sharp reverse rip -> dead stop
    scrub_vel = (
        2.6 * np.exp(-((u - 0.14) / 0.10) ** 2)
        - 3.8 * np.exp(-((u - 0.42) / 0.13) ** 2)
        + 1.9 * np.exp(-((u - 0.68) / 0.09) ** 2)
    )
    vinyl_pos = np.cumsum(scrub_vel) / SAMPLE_RATE

    # Rich harmonic source groove being scrubbed across stylus
    sig = (
        0.55 * np.sin(2.0 * np.pi * 340.0 * vinyl_pos)
        + 0.40 * np.sin(2.0 * np.pi * 510.0 * vinyl_pos)
        + 0.30 * np.sin(2.0 * np.pi * 785.0 * vinyl_pos)
        + 0.25 * np.sin(2.0 * np.pi * 1190.0 * vinyl_pos)
        + 0.18 * np.sin(2.0 * np.pi * 1760.0 * vinyl_pos)
    )
    # Velocity-coupled stylus hiss/crackle
    rng = np.random.default_rng(99)
    crackle = _bandpass_fft(rng.normal(0.0, 1.0, n), 1600.0, 7200.0)
    speed_mag = np.abs(scrub_vel)
    mono = (np.tanh(sig * 1.9) * (0.45 + 0.55 * speed_mag) + crackle * speed_mag * 0.22)
    mono = _bandpass_fft(mono, 420.0, 5400.0)

    env = (1.0 - np.exp(-t * 160.0)) * np.clip((1.0 - u) * 5.0, 0.0, 1.0)
    mono *= env
    stereo = np.stack([mono, np.roll(mono, 18) * 0.94], axis=1)
    return _apply_fades(stereo, fade_in_s=0.002, fade_out_s=0.025)


def synth_confetti_pop(duration: float = 1.55) -> np.ndarray:
    """Celebratory air-cannon cork pop + sparkling stereo confetti chimes."""
    n = int(duration * SAMPLE_RATE)
    t = np.linspace(0.0, duration, n, endpoint=False)
    rng = np.random.default_rng(2026)

    # Cork pop thump + crisp burst
    pop_f = 95.0 + 380.0 * np.exp(-t * 65.0)
    pop = np.sin(2.0 * np.pi * np.cumsum(pop_f) / SAMPLE_RATE) * np.exp(-t * 28.0) * 0.85
    burst = _bandpass_fft(rng.normal(0.0, 1.0, (n, 2)), 450.0, 6800.0) * np.exp(-t * 24.0)[:, None] * 0.65

    # Sparkling major pentatonic glitter cascade (D5..A6)
    notes = [587.33, 659.25, 739.99, 880.0, 1174.66, 1318.51, 1479.98, 1760.0, 2349.32]
    sparkle = np.zeros((n, 2))
    for i in range(18):
        onset = 0.04 + i * 0.042 + float(rng.uniform(0.0, 0.02))
        dt = np.maximum(t - onset, 0.0)
        mask = (t >= onset).astype(np.float64)
        hz = notes[i % len(notes)] * float(rng.uniform(0.996, 1.004))
        chime = mask * (
            np.sin(2.0 * np.pi * hz * dt) + 0.3 * np.sin(2.0 * np.pi * hz * 2.0 * dt)
        ) * np.exp(-dt * 5.2) * 0.14
        pan = float(rng.uniform(0.15, 0.85))
        sparkle[:, 0] += chime * math.sqrt(1.0 - pan)
        sparkle[:, 1] += chime * math.sqrt(pan)

    # Subtle paper flutter / fizz tail
    fizz = _bandpass_fft(rng.normal(0.0, 1.0, (n, 2)), 2600.0, 9500.0)
    fizz *= (np.exp(-np.maximum(t - 0.05, 0.0) * 2.6) * (t >= 0.03))[:, None] * 0.12

    mix = np.stack([pop, pop], axis=1) + burst + sparkle + fizz
    mix = _simple_reverb(mix, wet=0.30, decay=0.48)
    return _apply_fades(mix, fade_in_s=0.002, fade_out_s=0.14)


def synth_heroic_finale(duration: float = 3.5) -> np.ndarray:
    """Triumphant wide-stereo D-major-9 orchestral brass & strings finale chord."""
    n = int(duration * SAMPLE_RATE)
    t = np.linspace(0.0, duration, n, endpoint=False)

    # D2, A2, D3, F#3, A3, D4, E4, F#4
    chord_freqs = [73.42, 110.00, 146.83, 185.00, 220.00, 293.66, 329.63, 369.99]
    chord_weights = [1.0, 0.85, 0.90, 0.72, 0.78, 0.62, 0.42, 0.36]

    left = np.zeros(n)
    right = np.zeros(n)

    swell = (1.0 - np.exp(-t * 7.5)) * np.exp(-np.maximum(t - 1.1, 0.0) * 1.15)
    for idx, (hz, w) in enumerate(zip(chord_freqs, chord_weights)):
        pan = 0.25 + 0.50 * (idx / max(len(chord_freqs) - 1, 1))
        for det in (-0.004, 0.0, 0.004):
            f = hz * (1.0 + det)
            # Rich warm brass/string waveform (harmonics 1..5)
            voice = (
                np.sin(2.0 * np.pi * f * t)
                + 0.45 * np.sin(2.0 * np.pi * 2.0 * f * t)
                + 0.22 * np.sin(2.0 * np.pi * 3.0 * f * t)
                + 0.10 * np.sin(2.0 * np.pi * 4.0 * f * t)
            ) * (w / 3.0)
            left += voice * math.sqrt(1.0 - pan)
            right += voice * math.sqrt(pan)

    orchestra = np.stack([left * swell, right * swell], axis=1)
    orchestra = _lowpass_fft(np.tanh(orchestra * 0.9), 4200.0)

    # Timpani boom on beat 1
    timp_f = 73.42 + 45.0 * np.exp(-t * 18.0)
    timp = np.sin(2.0 * np.pi * np.cumsum(timp_f) / SAMPLE_RATE) * np.exp(-t * 2.8) * 0.85

    # Shimmering crash cymbal wash
    rng = np.random.default_rng(777)
    cymbal = _bandpass_fft(rng.normal(0.0, 1.0, (n, 2)), 3200.0, 11500.0)
    cymbal *= (1.0 - np.exp(-t * 22.0))[:, None] * np.exp(-t * 1.35)[:, None] * 0.22

    mix = orchestra + timp[:, None] + cymbal
    mix = _simple_reverb(mix, wet=0.40, decay=0.58)
    return _apply_fades(mix, fade_in_s=0.005, fade_out_s=0.35)


def generate_all_sfx(out_dir: str | Path) -> Dict[str, Path]:
    """Generate the complete Boredroom trailer SFX library as 48 kHz stereo WAV files."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    catalog = {
        "bwaaam": synth_bwaaam(),
        "sub_drop": synth_sub_drop(),
        "riser": synth_riser(),
        "whoosh_lr": synth_whoosh(0.55, pan_dir=1.0),
        "whoosh_rl": synth_whoosh(0.55, pan_dir=-1.0),
        "heartbeat_tick": synth_heartbeat_tick(),
        "record_scratch": synth_record_scratch(),
        "confetti_pop": synth_confetti_pop(),
        "heroic_finale": synth_heroic_finale(),
    }
    paths: Dict[str, Path] = {}
    for name, audio in catalog.items():
        paths[name] = write_wav(out / f"{name}.wav", audio)
    return paths


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent / "sfx"
    generated = generate_all_sfx(target)
    for k, p in generated.items():
        print(f"Generated {k:16s} -> {p} ({p.stat().st_size:,} bytes)")
