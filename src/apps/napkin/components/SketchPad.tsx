import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getStroke } from 'perfect-freehand';
import {
  ArrowUpRight,
  Circle,
  Download,
  Eraser,
  Grid3x3,
  Highlighter,
  Maximize2,
  Minimize2,
  PenTool,
  Redo2,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  triggerDownloadBlob,
  triggerDownloadText,
  uid,
  type NapkinSketch,
  type SketchStroke,
} from '@/core';

type SketchTool = SketchStroke['tool'] | 'eraser';

const SKETCH_COLORS: readonly { value: string; label: string; previewLight: string; previewDark: string }[] = [
  { value: 'ink', label: 'Adaptive Ink', previewLight: '#1D1D1F', previewDark: '#EDEDEC' },
  { value: '#0071E3', label: 'Ocean Blue', previewLight: '#0071E3', previewDark: '#3B8BF7' },
  { value: '#CA8A04', label: 'Amber Gold', previewLight: '#CA8A04', previewDark: '#FACC15' },
  { value: '#1D9A6C', label: 'Sage Green', previewLight: '#1D9A6C', previewDark: '#34D399' },
  { value: '#D93025', label: 'Crimson', previewLight: '#D93025', previewDark: '#F87171' },
  { value: '#7C3AED', label: 'Violet', previewLight: '#7C3AED', previewDark: '#A78BFA' },
  { value: '#EC4899', label: 'Rose', previewLight: '#EC4899', previewDark: '#F472B6' },
];

const STROKE_SIZES: readonly { label: string; value: number }[] = [
  { label: 'S', value: 2.6 },
  { label: 'M', value: 4.4 },
  { label: 'L', value: 7.8 },
];

const PAPER_MODES: readonly { value: NapkinSketch['paper']; label: string }[] = [
  { value: 'dots', label: 'Dots' },
  { value: 'grid', label: 'Grid' },
  { value: 'lines', label: 'Lines' },
  { value: 'blank', label: 'Blank' },
];

const HEIGHT_PRESETS = [220, 280, 380, 500];
const LOGICAL_WIDTH = 640;

function resolveStrokeColor(color: string, isDark: boolean): string {
  if (color === 'ink') return isDark ? '#EDEDEC' : '#1D1D1F';
  return color;
}

function getSvgPathFromStroke(points: number[][]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M ${x.toFixed(2)} ${y.toFixed(2)} L ${(x + 0.1).toFixed(2)} ${y.toFixed(2)}`;
  }
  const d: string[] = [];
  const [first, ...rest] = points;
  d.push(`M ${first[0].toFixed(2)} ${first[1].toFixed(2)}`);
  for (let i = 0; i < rest.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = rest[i];
    const mx = ((x0 + x1) / 2).toFixed(2);
    const my = ((y0 + y1) / 2).toFixed(2);
    d.push(`Q ${x0.toFixed(2)} ${y0.toFixed(2)} ${mx} ${my}`);
  }
  d.push('Z');
  return d.join(' ');
}

function drawPaperPattern(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  paper: NapkinSketch['paper'],
  isDark: boolean,
) {
  if (paper === 'blank') return;
  ctx.save();
  if (paper === 'dots') {
    ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(29, 29, 31, 0.14)';
    const step = 20;
    for (let y = step; y < height; y += step) {
      for (let x = step; x < width; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (paper === 'grid') {
    ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(29, 29, 31, 0.07)';
    ctx.lineWidth = 1;
    const step = 22;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
  } else if (paper === 'lines') {
    ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(29, 29, 31, 0.08)';
    ctx.lineWidth = 1;
    const step = 26;
    ctx.beginPath();
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawStrokeOnCanvas(
  ctx: CanvasRenderingContext2D,
  stroke: SketchStroke,
  isDark: boolean,
) {
  if (stroke.points.length === 0) return;
  const color = resolveStrokeColor(stroke.color, isDark);

  ctx.save();
  ctx.globalAlpha = stroke.opacity;

  if (stroke.tool === 'pen' || stroke.tool === 'highlighter') {
    const isHi = stroke.tool === 'highlighter';
    const inputPts = stroke.points.map(([x, y, p]) =>
      p !== undefined ? [x, y, p] : [x, y],
    );
    const outline = getStroke(inputPts, {
      size: isHi ? Math.max(stroke.size * 3.8, 14) : stroke.size * 1.45,
      thinning: isHi ? 0.05 : 0.55,
      smoothing: 0.52,
      streamline: 0.45,
      simulatePressure: stroke.points.every((p) => p[2] === undefined || p[2] === 0.5),
    });
    const pathStr = getSvgPathFromStroke(outline);
    if (pathStr) {
      const path2d = new Path2D(pathStr);
      ctx.fillStyle = color;
      ctx.fill(path2d);
    }
  } else if (stroke.points.length >= 2) {
    const [x0, y0] = stroke.points[0];
    const [x1, y1] = stroke.points[stroke.points.length - 1];
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1.5, stroke.size * 0.72);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.tool === 'rect') {
      const rx = Math.min(x0, x1);
      const ry = Math.min(y0, y1);
      const rw = Math.abs(x1 - x0);
      const rh = Math.abs(y1 - y0);
      const r = Math.min(8, rw / 4, rh / 4);
      ctx.beginPath();
      ctx.roundRect(rx, ry, rw, rh, r);
      ctx.stroke();
    } else if (stroke.tool === 'ellipse') {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const rx = Math.max(1, Math.abs(x1 - x0) / 2);
      const ry = Math.max(1, Math.abs(y1 - y0) / 2);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (stroke.tool === 'arrow') {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      const angle = Math.atan2(y1 - y0, x1 - x0);
      const headLen = Math.max(10, stroke.size * 3.2);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - headLen * Math.cos(angle - Math.PI / 6), y1 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - headLen * Math.cos(angle + Math.PI / 6), y1 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    }
  }

  ctx.restore();
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - x1) ** 2 + (py - y1) ** 2;
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

function hitTestStroke(stroke: SketchStroke, px: number, py: number, radius = 14): boolean {
  const pts = stroke.points;
  if (pts.length === 0) return false;
  const rSq = (radius + stroke.size) ** 2;

  if (stroke.tool === 'rect' && pts.length >= 2) {
    const [x0, y0] = pts[0];
    const [x1, y1] = pts[pts.length - 1];
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    return (
      pointToSegmentDistSq(px, py, minX, minY, maxX, minY) <= rSq ||
      pointToSegmentDistSq(px, py, maxX, minY, maxX, maxY) <= rSq ||
      pointToSegmentDistSq(px, py, maxX, maxY, minX, maxY) <= rSq ||
      pointToSegmentDistSq(px, py, minX, maxY, minX, minY) <= rSq
    );
  }

  if (stroke.tool === 'ellipse' && pts.length >= 2) {
    const [x0, y0] = pts[0];
    const [x1, y1] = pts[pts.length - 1];
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const rx = Math.max(4, Math.abs(x1 - x0) / 2);
    const ry = Math.max(4, Math.abs(y1 - y0) / 2);
    const norm = ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2;
    return norm >= 0.55 && norm <= 1.55;
  }

  if (stroke.tool === 'arrow' && pts.length >= 2) {
    const [x0, y0] = pts[0];
    const [x1, y1] = pts[pts.length - 1];
    return pointToSegmentDistSq(px, py, x0, y0, x1, y1) <= rSq;
  }

  if (pts.length === 1) {
    return (px - pts[0][0]) ** 2 + (py - pts[0][1]) ** 2 <= rSq;
  }
  for (let i = 1; i < pts.length; i++) {
    if (pointToSegmentDistSq(px, py, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= rSq) {
      return true;
    }
  }
  return false;
}

function buildSketchSvg(sketch: NapkinSketch, isDark: boolean): string {
  const w = LOGICAL_WIDTH;
  const h = sketch.height;
  const bg = isDark ? '#1B1B1D' : '#FFFFFF';
  const elements: string[] = [];

  for (const stroke of sketch.strokes) {
    if (stroke.points.length === 0) continue;
    const color = resolveStrokeColor(stroke.color, isDark);
    if (stroke.tool === 'pen' || stroke.tool === 'highlighter') {
      const isHi = stroke.tool === 'highlighter';
      const inputPts = stroke.points.map(([x, y, p]) =>
        p !== undefined ? [x, y, p] : [x, y],
      );
      const outline = getStroke(inputPts, {
        size: isHi ? Math.max(stroke.size * 3.8, 14) : stroke.size * 1.45,
        thinning: isHi ? 0.05 : 0.55,
        smoothing: 0.52,
        streamline: 0.45,
        simulatePressure: stroke.points.every((p) => p[2] === undefined || p[2] === 0.5),
      });
      const d = getSvgPathFromStroke(outline);
      if (d) {
        elements.push(`<path d="${d}" fill="${color}" fill-opacity="${stroke.opacity}" />`);
      }
    } else if (stroke.points.length >= 2) {
      const [x0, y0] = stroke.points[0];
      const [x1, y1] = stroke.points[stroke.points.length - 1];
      const sw = Math.max(1.5, stroke.size * 0.72).toFixed(2);
      if (stroke.tool === 'rect') {
        const rx = Math.min(x0, x1);
        const ry = Math.min(y0, y1);
        const rw = Math.abs(x1 - x0);
        const rh = Math.abs(y1 - y0);
        elements.push(
          `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" rx="6" fill="none" stroke="${color}" stroke-width="${sw}" stroke-opacity="${stroke.opacity}" />`,
        );
      } else if (stroke.tool === 'ellipse') {
        const cx = (x0 + x1) / 2;
        const cy = (y0 + y1) / 2;
        const rx = Math.abs(x1 - x0) / 2;
        const ry = Math.abs(y1 - y0) / 2;
        elements.push(
          `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-opacity="${stroke.opacity}" />`,
        );
      } else if (stroke.tool === 'arrow') {
        const angle = Math.atan2(y1 - y0, x1 - x0);
        const headLen = Math.max(10, stroke.size * 3.2);
        const ax1 = x1 - headLen * Math.cos(angle - Math.PI / 6);
        const ay1 = y1 - headLen * Math.sin(angle - Math.PI / 6);
        const ax2 = x1 - headLen * Math.cos(angle + Math.PI / 6);
        const ay2 = y1 - headLen * Math.sin(angle + Math.PI / 6);
        elements.push(
          `<path d="M ${x0.toFixed(1)} ${y0.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} M ${ax1.toFixed(1)} ${ay1.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} L ${ax2.toFixed(1)} ${ay2.toFixed(1)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${stroke.opacity}" />`,
        );
      }
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`,
    `  <rect width="100%" height="100%" fill="${bg}" rx="10" />`,
    ...elements.map((el) => `  ${el}`),
    '</svg>',
  ].join('\n');
}

export interface SketchPadProps {
  sketch: NapkinSketch;
  isDark: boolean;
  onChange: (next: NapkinSketch) => void;
  onRemove: () => void;
}

export function SketchPad({ sketch, isDark, onChange, onRemove }: SketchPadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<SketchTool>('pen');
  const [color, setColor] = useState<string>('ink');
  const [size, setSize] = useState<number>(4.4);
  const [draftStroke, setDraftStroke] = useState<SketchStroke | null>(null);
  const [redoStack, setRedoStack] = useState<SketchStroke[][]>([]);
  const [historyStack, setHistoryStack] = useState<SketchStroke[][]>([]);
  const erasingRef = useRef(false);
  const erasedDuringDragRef = useRef(false);
  const resizingRef = useRef<{ startY: number; startH: number } | null>(null);

  const strokesRef = useRef(sketch.strokes);
  strokesRef.current = sketch.strokes;

  // Render strokes + paper background onto HiDPI canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const backingW = Math.round(LOGICAL_WIDTH * dpr);
    const backingH = Math.round(sketch.height * dpr);
    if (canvas.width !== backingW || canvas.height !== backingH) {
      canvas.width = backingW;
      canvas.height = backingH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, LOGICAL_WIDTH, sketch.height);
    drawPaperPattern(ctx, LOGICAL_WIDTH, sketch.height, sketch.paper, isDark);

    for (const s of sketch.strokes) {
      drawStrokeOnCanvas(ctx, s, isDark);
    }
    if (draftStroke) {
      drawStrokeOnCanvas(ctx, draftStroke, isDark);
    }
    ctx.restore();
  }, [sketch.strokes, sketch.height, sketch.paper, draftStroke, isDark]);

  const toLogicalPoint = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>): [number, number, number] => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * LOGICAL_WIDTH;
      const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * sketch.height;
      const pressure = e.pressure > 0 && e.pressure < 1 ? e.pressure : 0.5;
      return [Number(x.toFixed(1)), Number(y.toFixed(1)), Number(pressure.toFixed(2))];
    },
    [sketch.height],
  );

  const commitStrokes = useCallback(
    (nextStrokes: SketchStroke[], pushUndo = true) => {
      if (pushUndo) {
        setHistoryStack((prev) => [...prev.slice(-39), strokesRef.current]);
        setRedoStack([]);
      }
      onChange({ ...sketch, strokes: nextStrokes });
    },
    [onChange, sketch],
  );

  const eraseAt = useCallback(
    (px: number, py: number) => {
      const current = strokesRef.current;
      const remaining = current.filter((s) => !hitTestStroke(s, px, py));
      if (remaining.length !== current.length) {
        if (!erasedDuringDragRef.current) {
          setHistoryStack((prev) => [...prev.slice(-39), current]);
          setRedoStack([]);
          erasedDuringDragRef.current = true;
        }
        onChange({ ...sketch, strokes: remaining });
      }
    },
    [onChange, sketch],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toLogicalPoint(e);

    if (tool === 'eraser') {
      erasingRef.current = true;
      erasedDuringDragRef.current = false;
      eraseAt(pt[0], pt[1]);
      return;
    }

    const activeColor = tool === 'highlighter' && color === 'ink' ? '#FACC15' : color;
    setDraftStroke({
      id: uid('st'),
      tool,
      color: activeColor,
      size,
      opacity: tool === 'highlighter' ? 0.36 : 1,
      points: [pt],
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (erasingRef.current) {
      const pt = toLogicalPoint(e);
      eraseAt(pt[0], pt[1]);
      return;
    }
    if (!draftStroke) return;
    const pt = toLogicalPoint(e);
    setDraftStroke((prev) => {
      if (!prev) return null;
      if (prev.tool === 'rect' || prev.tool === 'ellipse' || prev.tool === 'arrow') {
        return { ...prev, points: [prev.points[0], pt] };
      }
      return { ...prev, points: [...prev.points, pt] };
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (erasingRef.current) {
      erasingRef.current = false;
      erasedDuringDragRef.current = false;
      return;
    }
    if (!draftStroke) return;
    const finalized =
      draftStroke.points.length === 1
        ? {
            ...draftStroke,
            points: [
              draftStroke.points[0],
              [draftStroke.points[0][0] + 0.5, draftStroke.points[0][1] + 0.5, 0.5] as [
                number,
                number,
                number,
              ],
            ],
          }
        : draftStroke;
    setDraftStroke(null);
    commitStrokes([...sketch.strokes, finalized], true);
  };

  const handleUndo = () => {
    if (historyStack.length > 0) {
      const prev = historyStack[historyStack.length - 1];
      setHistoryStack((h) => h.slice(0, -1));
      setRedoStack((r) => [...r, sketch.strokes]);
      onChange({ ...sketch, strokes: prev });
    } else if (sketch.strokes.length > 0) {
      const prev = sketch.strokes.slice(0, -1);
      setRedoStack((r) => [...r, sketch.strokes]);
      onChange({ ...sketch, strokes: prev });
    }
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setHistoryStack((h) => [...h, sketch.strokes]);
    onChange({ ...sketch, strokes: next });
  };

  const handleClear = () => {
    if (sketch.strokes.length === 0) return;
    commitStrokes([], true);
  };

  const handleCyclePaper = () => {
    const idx = PAPER_MODES.findIndex((p) => p.value === sketch.paper);
    const next = PAPER_MODES[(idx + 1) % PAPER_MODES.length].value;
    onChange({ ...sketch, paper: next });
  };

  const handleToggleHeight = () => {
    const nextH = HEIGHT_PRESETS.find((h) => h > sketch.height) ?? HEIGHT_PRESETS[0];
    onChange({ ...sketch, height: nextH });
  };

  const handleExportPng = () => {
    const exportCanvas = document.createElement('canvas');
    const scale = 2;
    exportCanvas.width = LOGICAL_WIDTH * scale;
    exportCanvas.height = sketch.height * scale;
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.fillStyle = isDark ? '#1B1B1D' : '#FFFFFF';
    ctx.fillRect(0, 0, LOGICAL_WIDTH, sketch.height);
    drawPaperPattern(ctx, LOGICAL_WIDTH, sketch.height, sketch.paper, isDark);
    for (const s of sketch.strokes) {
      drawStrokeOnCanvas(ctx, s, isDark);
    }
    const baseName = (sketch.title || 'napkin-sketch').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    exportCanvas.toBlob((blob) => {
      if (blob) triggerDownloadBlob(blob, `${baseName}.png`);
    }, 'image/png');
  };

  const handleExportSvg = () => {
    const svg = buildSketchSvg(sketch, isDark);
    const baseName = (sketch.title || 'napkin-sketch').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerDownloadText(svg, `${baseName}.svg`, 'image/svg+xml;charset=utf-8');
  };

  // Drag-resize bottom bar
  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizingRef.current = { startY: e.clientY, startH: sketch.height };
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizingRef.current) return;
    const dy = e.clientY - resizingRef.current.startY;
    const nextH = Math.max(180, Math.min(680, Math.round(resizingRef.current.startH + dy)));
    if (nextH !== sketch.height) {
      onChange({ ...sketch, height: nextH });
    }
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    resizingRef.current = null;
  };

  const canUndo = historyStack.length > 0 || sketch.strokes.length > 0;
  const canRedo = redoStack.length > 0;
  const currentPaperLabel = useMemo(
    () => PAPER_MODES.find((p) => p.value === sketch.paper)?.label ?? 'Dots',
    [sketch.paper],
  );

  return (
    <div className="nk-sketch-card">
      <div className="nk-sketch-head">
        <div className="nk-sketch-head-top">
          <input
            type="text"
            className="nk-sketch-title-input"
            value={sketch.title ?? ''}
            placeholder="Untitled sketch…"
            aria-label="Sketch title"
            onChange={(e) => onChange({ ...sketch, title: e.target.value })}
          />

          <div className="nk-sketch-actions">
            <button
              type="button"
              className="br-btn br-btn-xs br-btn-ghost"
              title={`Paper background: ${currentPaperLabel} (click to cycle)`}
              onClick={handleCyclePaper}
            >
              <Grid3x3 size={12} /> {currentPaperLabel}
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              title="Cycle canvas height"
              onClick={handleToggleHeight}
            >
              {sketch.height >= 460 ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            </button>
            <button
              type="button"
              className="br-btn br-btn-xs br-btn-ghost"
              title="Export PNG"
              onClick={handleExportPng}
            >
              <Download size={12} /> PNG
            </button>
            <button
              type="button"
              className="br-btn br-btn-xs br-btn-ghost"
              title="Export SVG"
              onClick={handleExportSvg}
            >
              SVG
            </button>
            {sketch.strokes.length > 0 && (
              <button
                type="button"
                className="br-btn br-btn-xs br-btn-ghost"
                title="Clear all strokes"
                onClick={handleClear}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm nk-danger-icon"
              title="Remove sketch block"
              aria-label="Remove sketch block"
              onClick={onRemove}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        <div className="nk-sketch-tools" role="toolbar" aria-label="Sketch tools">
          <button
            type="button"
            className="nk-sketch-tool-btn"
            data-active={tool === 'pen'}
            title="Ink Pen (velocity tapered)"
            onClick={() => setTool('pen')}
          >
            <PenTool size={14} />
          </button>
          <button
            type="button"
            className="nk-sketch-tool-btn"
            data-active={tool === 'highlighter'}
            title="Highlighter"
            onClick={() => setTool('highlighter')}
          >
            <Highlighter size={14} />
          </button>
          <button
            type="button"
            className="nk-sketch-tool-btn"
            data-active={tool === 'rect'}
            title="Rectangle"
            onClick={() => setTool('rect')}
          >
            <Square size={14} />
          </button>
          <button
            type="button"
            className="nk-sketch-tool-btn"
            data-active={tool === 'ellipse'}
            title="Ellipse"
            onClick={() => setTool('ellipse')}
          >
            <Circle size={14} />
          </button>
          <button
            type="button"
            className="nk-sketch-tool-btn"
            data-active={tool === 'arrow'}
            title="Arrow"
            onClick={() => setTool('arrow')}
          >
            <ArrowUpRight size={14} />
          </button>
          <button
            type="button"
            className="nk-sketch-tool-btn"
            data-active={tool === 'eraser'}
            title="Stroke Eraser"
            onClick={() => setTool('eraser')}
          >
            <Eraser size={14} />
          </button>

          <span className="nk-sketch-sep" />

          <div className="nk-sketch-swatches" role="radiogroup" aria-label="Ink color">
            {SKETCH_COLORS.map((swatch) => (
              <button
                key={swatch.value}
                type="button"
                className="nk-sketch-swatch"
                data-active={color === swatch.value}
                title={swatch.label}
                aria-label={swatch.label}
                style={{ background: isDark ? swatch.previewDark : swatch.previewLight }}
                onClick={() => {
                  setColor(swatch.value);
                  if (tool === 'eraser') setTool('pen');
                }}
              />
            ))}
          </div>

          <span className="nk-sketch-sep" />

          <div className="nk-sketch-sizes">
            {STROKE_SIZES.map((s) => (
              <button
                key={s.label}
                type="button"
                className="nk-sketch-size-btn"
                data-active={size === s.value}
                title={`Stroke size ${s.label}`}
                onClick={() => setSize(s.value)}
              >
                {s.label}
              </button>
            ))}
          </div>

          <span className="nk-sketch-sep" />

          <button
            type="button"
            className="nk-sketch-tool-btn"
            disabled={!canUndo}
            title="Undo stroke"
            onClick={handleUndo}
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="nk-sketch-tool-btn"
            disabled={!canRedo}
            title="Redo stroke"
            onClick={handleRedo}
          >
            <Redo2 size={14} />
          </button>
        </div>
      </div>

      <div className="nk-sketch-stage" style={{ aspectRatio: `${LOGICAL_WIDTH} / ${sketch.height}` }}>
        <canvas
          ref={canvasRef}
          className="nk-sketch-canvas"
          data-tool={tool}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
        {sketch.strokes.length === 0 && !draftStroke && (
          <div className="nk-sketch-watermark" aria-hidden="true">
            Sketch a diagram, wireframe, or coffee-fueled curve…
          </div>
        )}
      </div>

      <div
        className="nk-sketch-resize-bar"
        title="Drag to resize canvas height"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
      >
        <span className="nk-sketch-resize-pill" />
      </div>
    </div>
  );
}
