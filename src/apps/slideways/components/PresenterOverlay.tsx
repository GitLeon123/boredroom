import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  MonitorOff,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { SlideDeck } from '@/core';
import { STAGE_HEIGHT, STAGE_WIDTH } from '../types';
import { SlideRenderer, SlideThumbnail } from './SlideRenderer';

export interface PresenterOverlayProps {
  deck: SlideDeck;
  initialSlideIndex: number;
  onExit: () => void;
  onTriggerConfetti: () => void;
}

interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function PresenterOverlay({
  deck,
  initialSlideIndex,
  onExit,
  onTriggerConfetti,
}: PresenterOverlayProps) {
  const [slideIdx, setSlideIdx] = useState(() =>
    Math.min(Math.max(0, initialSlideIndex), Math.max(0, deck.slides.length - 1)),
  );
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const [buildStep, setBuildStep] = useState(0);
  const [laserOn, setLaserOn] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [curtain, setCurtain] = useState<'none' | 'black' | 'white'>('none');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [timerPaused, setTimerPaused] = useState(false);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  const laserCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trailRef = useRef<LaserPoint[]>([]);

  const currentSlide = deck.slides[slideIdx] ?? deck.slides[0];
  const nextSlide = deck.slides[slideIdx + 1] ?? null;

  const maxBuildForSlide = useCallback(
    (idx: number) => {
      const s = deck.slides[idx];
      if (!s) return 0;
      return s.elements.reduce((m, el) => Math.max(m, el.buildOrder ?? 0), 0);
    },
    [deck.slides],
  );

  const currentMaxBuild = useMemo(
    () => maxBuildForSlide(slideIdx),
    [maxBuildForSlide, slideIdx],
  );

  const goNext = useCallback(() => {
    if (curtain !== 'none') {
      setCurtain('none');
      return;
    }
    if (buildStep < currentMaxBuild) {
      setBuildStep((s) => s + 1);
      return;
    }
    if (slideIdx < deck.slides.length - 1) {
      setDirection('next');
      setSlideIdx((i) => i + 1);
      setBuildStep(0);
    }
  }, [buildStep, currentMaxBuild, curtain, deck.slides.length, slideIdx]);

  const goPrev = useCallback(() => {
    if (curtain !== 'none') {
      setCurtain('none');
      return;
    }
    if (buildStep > 0) {
      setBuildStep((s) => s - 1);
      return;
    }
    if (slideIdx > 0) {
      const prevIdx = slideIdx - 1;
      setDirection('prev');
      setSlideIdx(prevIdx);
      setBuildStep(maxBuildForSlide(prevIdx));
    }
  }, [buildStep, curtain, maxBuildForSlide, slideIdx]);

  // Viewport resize listener
  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Rehearsal timer
  useEffect(() => {
    if (timerPaused) return;
    const id = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerPaused]);

  // Presenter Hotkeys
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key;
      const lower = key.toLowerCase();
      if (key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (curtain !== 'none') {
          setCurtain('none');
        } else {
          onExit();
        }
        return;
      }
      if (key === 'ArrowRight' || key === ' ' || key === 'Enter' || key === 'PageDown') {
        e.preventDefault();
        goNext();
        return;
      }
      if (key === 'ArrowLeft' || key === 'PageUp' || key === 'Backspace') {
        e.preventDefault();
        goPrev();
        return;
      }
      if (key === 'Home') {
        e.preventDefault();
        setDirection('prev');
        setSlideIdx(0);
        setBuildStep(0);
        return;
      }
      if (key === 'End') {
        e.preventDefault();
        setDirection('next');
        setSlideIdx(Math.max(0, deck.slides.length - 1));
        setBuildStep(0);
        return;
      }
      if (lower === 'l') {
        e.preventDefault();
        setLaserOn((v) => !v);
        return;
      }
      if (lower === 'n') {
        e.preventDefault();
        setNotesOpen((v) => !v);
        return;
      }
      if (lower === 'b') {
        e.preventDefault();
        setCurtain((c) => (c === 'black' ? 'none' : 'black'));
        return;
      }
      if (lower === 'w') {
        e.preventDefault();
        setCurtain((c) => (c === 'white' ? 'none' : 'white'));
        return;
      }
      if (lower === 'c') {
        e.preventDefault();
        onTriggerConfetti();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [curtain, deck.slides.length, goNext, goPrev, onExit, onTriggerConfetti]);

  // Smooth Glowing Red Laser Pointer Trail Canvas Loop
  useEffect(() => {
    const canvas = laserCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(viewport.w * dpr);
    canvas.height = Math.round(viewport.h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!laserOn) {
      trailRef.current = [];
      ctx.clearRect(0, 0, viewport.w, viewport.h);
      return;
    }

    let raf = 0;
    const TRAIL_MS = 320;

    const tick = () => {
      ctx.clearRect(0, 0, viewport.w, viewport.h);
      const now = performance.now();
      const pts = trailRef.current;
      while (pts.length > 0 && now - pts[0].t > TRAIL_MS) {
        pts.shift();
      }

      if (pts.length > 0) {
        for (let i = 1; i < pts.length; i++) {
          const p0 = pts[i - 1];
          const p1 = pts[i];
          const life = Math.max(0, 1 - (now - p1.t) / TRAIL_MS);
          // Outer soft glow
          ctx.strokeStyle = `rgba(239, 68, 68, ${(life * 0.35).toFixed(3)})`;
          ctx.lineWidth = 10 * life;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();

          // Inner hot core
          ctx.strokeStyle = `rgba(254, 202, 202, ${(life * 0.85).toFixed(3)})`;
          ctx.lineWidth = 3 * life;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }

        const head = pts[pts.length - 1];
        const grad = ctx.createRadialGradient(head.x, head.y, 1, head.x, head.y, 20);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
        grad.addColorStop(0.25, 'rgba(239, 68, 68, 0.95)');
        grad.addColorStop(0.65, 'rgba(239, 68, 68, 0.32)');
        grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(head.x, head.y, 20, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [laserOn, viewport.h, viewport.w]);

  const notesHeight = notesOpen ? 210 : 0;
  const availW = Math.max(320, viewport.w - 48);
  const availH = Math.max(200, viewport.h - notesHeight - 92);
  const stageScale = Math.min(availW / STAGE_WIDTH, availH / STAGE_HEIGHT);

  const transitionClass =
    deck.transition === 'slide'
      ? direction === 'next'
        ? 'sw-pres-anim-slide-next'
        : 'sw-pres-anim-slide-prev'
      : `sw-pres-anim-${deck.transition}`;

  const progressPct = ((slideIdx + 1) / Math.max(1, deck.slides.length)) * 100;

  return (
    <div
      className={`sw-presenter ${laserOn ? 'is-laser-active' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Presentation Mode"
      onPointerMove={(e) => {
        if (laserOn) {
          trailRef.current.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        }
      }}
    >
      {/* Main Interactive Stage Area */}
      <div
        className="sw-pres-stage-area"
        onClick={(e) => {
          if (e.button === 0) goNext();
        }}
      >
        {currentSlide && (
          <div
            className="sw-pres-scaler"
            style={{
              width: STAGE_WIDTH * stageScale,
              height: STAGE_HEIGHT * stageScale,
            }}
          >
            <div
              key={currentSlide.id}
              className={`sw-pres-slide-frame ${transitionClass}`}
              style={{
                width: STAGE_WIDTH,
                height: STAGE_HEIGHT,
                transform: `scale(${stageScale})`,
              }}
            >
              <SlideRenderer
                slide={currentSlide}
                theme={deck.theme}
                slideIndex={slideIdx}
                totalSlides={deck.slides.length}
                buildStep={buildStep}
                showPageNumber={true}
                interactive={false}
              />
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Rehearsal / Speaker Notes HUD (N) */}
      {notesOpen && currentSlide && (
        <div className="sw-pres-notes-hud" onClick={(e) => e.stopPropagation()}>
          <div className="sw-pres-notes-main">
            <div className="sw-pres-notes-head">
              <span className="sw-pres-notes-kicker">
                Speaker Notes · Slide {slideIdx + 1} of {deck.slides.length}
                {currentMaxBuild > 0 && ` · Build ${buildStep}/${currentMaxBuild}`}
              </span>
              <div className="sw-pres-timer-group">
                <span className="sw-pres-clock br-tabular">{formatClock(elapsedSec)}</span>
                <button
                  type="button"
                  className="sw-pres-mini-btn"
                  title={timerPaused ? 'Resume timer' : 'Pause timer'}
                  onClick={() => setTimerPaused((p) => !p)}
                >
                  {timerPaused ? <Play size={11} /> : <Pause size={11} />}
                </button>
                <button
                  type="button"
                  className="sw-pres-mini-btn"
                  title="Reset timer"
                  onClick={() => setElapsedSec(0)}
                >
                  <RotateCcw size={11} />
                </button>
              </div>
            </div>
            <div className="sw-pres-notes-text">
              {currentSlide.speakerNotes?.trim() ||
                'No speaker notes for this slide. Improvise confidently.'}
            </div>
          </div>

          <div className="sw-pres-up-next">
            <div className="sw-pres-notes-kicker">Up Next</div>
            {nextSlide ? (
              <div className="sw-pres-next-thumb" onClick={goNext}>
                <SlideThumbnail
                  slide={nextSlide}
                  theme={deck.theme}
                  width={186}
                  slideIndex={slideIdx + 1}
                  totalSlides={deck.slides.length}
                />
              </div>
            ) : (
              <div className="sw-pres-end-card">
                <Sparkles size={16} />
                <span>End of Deck</span>
                <small>Press C for Confetti!</small>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating Presenter Control Bar */}
      <div className="sw-pres-hud" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="sw-pres-btn"
          disabled={slideIdx === 0 && buildStep === 0}
          onClick={goPrev}
          title="Previous (←)"
        >
          <ChevronLeft size={15} />
        </button>

        <span className="sw-pres-counter br-tabular">
          {slideIdx + 1} / {deck.slides.length}
          {currentMaxBuild > 0 && (
            <span className="sw-pres-step-pill">
              +{buildStep}/{currentMaxBuild}
            </span>
          )}
        </span>

        <button
          type="button"
          className="sw-pres-btn"
          disabled={slideIdx >= deck.slides.length - 1 && buildStep >= currentMaxBuild}
          onClick={goNext}
          title="Next (→ / Space)"
        >
          <ChevronRight size={15} />
        </button>

        <span className="sw-pres-sep" />

        <button
          type="button"
          className="sw-pres-btn"
          data-active={laserOn}
          onClick={() => setLaserOn((v) => !v)}
          title="Red Laser Pointer (L)"
        >
          <Radio size={14} /> Laser
        </button>

        <button
          type="button"
          className="sw-pres-btn"
          data-active={notesOpen}
          onClick={() => setNotesOpen((v) => !v)}
          title="Speaker Notes & Rehearsal HUD (N)"
        >
          <FileText size={14} /> Notes
        </button>

        <button
          type="button"
          className="sw-pres-btn"
          data-active={curtain !== 'none'}
          onClick={() => setCurtain((c) => (c === 'black' ? 'none' : 'black'))}
          title="Blackout (B) · Whiteout (W)"
        >
          <MonitorOff size={14} />
        </button>

        <button
          type="button"
          className="sw-pres-btn"
          onClick={onTriggerConfetti}
          title="Audience Confetti (C)"
        >
          <Sparkles size={14} />
        </button>

        <span className="sw-pres-sep" />

        <span className="sw-pres-hud-clock br-tabular">{formatClock(elapsedSec)}</span>

        <button
          type="button"
          className="sw-pres-btn sw-pres-exit"
          onClick={onExit}
          title="Exit Presenter Mode (Esc)"
        >
          <X size={14} /> Exit
        </button>
      </div>

      {/* Hairline Progress Bar */}
      <div className="sw-pres-progress" style={{ width: `${progressPct}%` }} />

      {/* Blackout / Whiteout Curtain */}
      {curtain !== 'none' && (
        <div
          className="sw-pres-curtain"
          style={{
            background: curtain === 'black' ? '#000000' : '#FFFFFF',
            color: curtain === 'black' ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.4)',
          }}
          onClick={() => setCurtain('none')}
        >
          <span>Press {curtain === 'black' ? 'B' : 'W'}, Esc, or click to resume</span>
        </div>
      )}

      {/* Glowing Red Laser Trail Canvas */}
      <canvas ref={laserCanvasRef} className="sw-pres-laser-canvas" />
    </div>
  );
}
