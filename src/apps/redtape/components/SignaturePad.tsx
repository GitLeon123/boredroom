import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, PenTool } from 'lucide-react';

export interface SignaturePadProps {
  value: string;
  onChange: (dataUrl: string) => void;
  accentColor?: string;
  height?: number;
}

export function SignaturePad({
  value,
  onChange,
  accentColor = '#1D1D1F',
  height = 144,
}: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(Boolean(value));

  const setupCanvas = useCallback(
    (restoreDataUrl?: string) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(260, Math.floor(rect.width || 480));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = width * dpr;
      canvas.height = height * dpr;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      // Subtle guide baseline
      ctx.save();
      ctx.strokeStyle = 'rgba(29, 29, 31, 0.14)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(20, height - 30);
      ctx.lineTo(width - 20, height - 30);
      ctx.stroke();
      ctx.restore();

      if (restoreDataUrl && restoreDataUrl.startsWith('data:image/')) {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, width, height);
        };
        img.src = restoreDataUrl;
      }
    },
    [height],
  );

  useEffect(() => {
    setupCanvas(value);
    setHasInk(Boolean(value));
  }, [setupCanvas, value]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPoint(e);
    lastPtRef.current = pt;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#1D1D1F';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    setHasInk(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !lastPtRef.current) return;

    const pt = getPoint(e);
    ctx.strokeStyle = '#1D1D1F';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPtRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const png = canvas.toDataURL('image/png');
      onChange(png);
    } catch {
      // Ignore tainted canvas errors
    }
  };

  const handleClear = () => {
    setupCanvas();
    setHasInk(false);
    onChange('');
  };

  return (
    <div className="rt-sig-wrap">
      <div className="rt-sig-stage" style={{ borderColor: hasInk ? accentColor : undefined }}>
        <canvas
          ref={canvasRef}
          className="rt-sig-canvas"
          style={{ height }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          aria-label="Signature drawing pad"
        />
        {!hasInk && (
          <div className="rt-sig-placeholder" aria-hidden="true">
            <PenTool size={14} /> Sign above the line
          </div>
        )}
      </div>
      <div className="rt-sig-toolbar">
        <span className="rt-sig-hint">Draw with mouse, trackpad, or touch</span>
        <button
          type="button"
          className="br-btn br-btn-xs br-btn-subtle"
          disabled={!hasInk}
          onClick={handleClear}
        >
          <Eraser size={12} /> Clear signature
        </button>
      </div>
    </div>
  );
}
