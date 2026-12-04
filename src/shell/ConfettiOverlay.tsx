import { useEffect, useRef } from 'react';
import { useWorkspace } from '@/storage';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  color: string;
  rotation: number;
  vr: number;
  alpha: number;
}

const COLORS = ['#0071E3', '#1D9A6C', '#D97706', '#BE185D', '#4F46E5', '#FACC15', '#38BDF8'];

export function ConfettiOverlay() {
  const { confettiTick } = useWorkspace();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (confettiTick <= 0) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const particles: Particle[] = Array.from({ length: 110 }, (_, idx) => {
      const fromLeft = idx % 2 === 0;
      const angle = fromLeft
        ? -Math.PI * (0.25 + Math.random() * 0.35)
        : -Math.PI * (0.4 + Math.random() * 0.35);
      const speed = 7 + Math.random() * 11;
      return {
        x: fromLeft ? width * 0.18 + Math.random() * 80 : width * 0.82 - Math.random() * 80,
        y: height * 0.62 + Math.random() * 40,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 4,
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 4,
        color: COLORS[idx % COLORS.length],
        rotation: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.25,
        alpha: 1,
      };
    });

    let rafId = 0;
    const step = () => {
      ctx.clearRect(0, 0, width, height);
      let alive = 0;

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.34;
        p.vx *= 0.99;
        p.rotation += p.vr;
        if (p.y > height * 0.78) {
          p.alpha -= 0.025;
        }
        if (p.alpha > 0.02 && p.y < height + 40) {
          alive++;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }

      if (alive > 0) {
        rafId = requestAnimationFrame(step);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, [confettiTick]);

  return <canvas ref={canvasRef} className="br-confetti-canvas" aria-hidden="true" />;
}
