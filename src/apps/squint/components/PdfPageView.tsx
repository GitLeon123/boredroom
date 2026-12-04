import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import {
  clamp,
  nowIso,
  uid,
  type PdfAnnotation,
  type SketchStroke,
  type SquintWorkspace,
} from '@/core';
import type { PdfJsDocument, PdfNormalizedRect, PdfPageText, PdfSearchMatch } from '@/engines/pdf';
import {
  buildFreehandPath,
  clientPointToPageNorm,
  getRotatedDimensions,
  getSignatureFontCss,
  getSignatureViewBox,
  type SquintTool,
} from '../utils';

export interface TextSelectionPayload {
  page: number;
  text: string;
  rects: PdfNormalizedRect[];
  anchorX: number;
  anchorY: number;
}

export interface ArmedStamp {
  label: string;
  color: string;
}

export type SavedSignature = SquintWorkspace['savedSignatures'][number];

export interface PdfPageViewProps {
  doc: PdfJsDocument;
  fileId: string;
  pageNumber: number;
  scale: number;
  rotation: number;
  baseWidth: number;
  baseHeight: number;
  darkReading: boolean;
  lazy: boolean;
  pageText: PdfPageText | undefined;
  searchMatches: readonly PdfSearchMatch[];
  activeSearchMatchIndex: number;
  annotations: readonly PdfAnnotation[];
  showAnnotations: boolean;
  activeTool: SquintTool;
  activeColor: string;
  inkSize: number;
  armedStamp: ArmedStamp | null;
  armedSignature: SavedSignature | null;
  selectedAnnotationId: string | null;
  onSelectAnnotation: (id: string | null) => void;
  onAddAnnotation: (ann: PdfAnnotation) => void;
  onUpdateAnnotation: (id: string, patch: Partial<PdfAnnotation>) => void;
  onDeleteAnnotation: (id: string) => void;
  onTextSelected: (payload: TextSelectionPayload) => void;
  onPageVisible?: (pageNumber: number, ratio: number) => void;
  pageRef?: (el: HTMLDivElement | null) => void;
}

interface ActiveDragRect {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

interface MovingAnnotationState {
  id: string;
  startNormX: number;
  startNormY: number;
  origX: number;
  origY: number;
}

export function PdfPageView({
  doc,
  fileId,
  pageNumber,
  scale,
  rotation,
  baseWidth,
  baseHeight,
  darkReading,
  lazy,
  pageText,
  searchMatches,
  activeSearchMatchIndex,
  annotations,
  showAnnotations,
  activeTool,
  activeColor,
  inkSize,
  armedStamp,
  armedSignature,
  selectedAnnotationId,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onTextSelected,
  onPageVisible,
  pageRef,
}: PdfPageViewProps) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);

  const [inView, setInView] = useState(!lazy);
  const [renderedOnce, setRenderedOnce] = useState(false);

  // Interactive drawing / moving state
  const [liveInkPoints, setLiveInkPoints] = useState<[number, number, number?][] | null>(null);
  const [liveDragRect, setLiveDragRect] = useState<ActiveDragRect | null>(null);
  const [movingAnn, setMovingAnn] = useState<MovingAnnotationState | null>(null);
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);

  const pageWidth = Math.max(1, Math.round(baseWidth * scale));
  const pageHeight = Math.max(1, Math.round(baseHeight * scale));
  const { outerWidth, outerHeight } = getRotatedDimensions(pageWidth, pageHeight, rotation);

  // Lazy rendering observer + current-page visibility reporter
  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;

    const renderObs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
          }
        }
      },
      { rootMargin: '450px 0px' },
    );
    renderObs.observe(el);

    let visObs: IntersectionObserver | null = null;
    if (onPageVisible) {
      visObs = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            onPageVisible(pageNumber, entry.intersectionRatio);
          }
        },
        { threshold: [0, 0.25, 0.5, 0.75, 1] },
      );
      visObs.observe(el);
    }

    return () => {
      renderObs.disconnect();
      visObs?.disconnect();
    };
  }, [onPageVisible, pageNumber]);

  // Render HiDPI canvas whenever inView, doc, pageNumber, or scale changes
  useEffect(() => {
    if (!inView || !canvasRef.current) return;
    let cancelled = false;
    let cancelTask: (() => void) | null = null;

    const render = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const { renderPdfPageToCanvas } = await import('@/engines/pdf');
      const task = await renderPdfPageToCanvas(doc, pageNumber, canvas, {
        scale,
      });
      cancelTask = task.cancel;
      if (cancelled) {
        task.cancel();
        return;
      }
      await task.promise;
      if (!cancelled) setRenderedOnce(true);
    };

    void render().catch(() => {
      // Ignore cancelled render task errors
    });

    return () => {
      cancelled = true;
      cancelTask?.();
    };
  }, [doc, inView, pageNumber, scale]);

  const getPageNormFromEvent = (e: React.PointerEvent | PointerEvent) => {
    const outer = outerRef.current;
    if (!outer) return { x: 0, y: 0 };
    return clientPointToPageNorm(e.clientX, e.clientY, outer.getBoundingClientRect(), rotation);
  };

  // Drag-move an existing annotation (stamp, signature, sticky note, textbox, rect, redaction)
  useEffect(() => {
    if (!movingAnn) return;

    const onMove = (e: PointerEvent) => {
      const outer = outerRef.current;
      if (!outer) return;
      const pt = clientPointToPageNorm(e.clientX, e.clientY, outer.getBoundingClientRect(), rotation);
      const dx = pt.x - movingAnn.startNormX;
      const dy = pt.y - movingAnn.startNormY;
      onUpdateAnnotation(movingAnn.id, {
        x: clamp(movingAnn.origX + dx, 0, 0.96),
        y: clamp(movingAnn.origY + dy, 0, 0.96),
      });
    };

    const onUp = () => setMovingAnn(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [movingAnn, onUpdateAnnotation, rotation]);

  const isDrawingMode = activeTool !== 'select';

  const handleOverlayPointerDown = (e: React.PointerEvent) => {
    if (!isDrawingMode || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const pt = getPageNormFromEvent(e);

    // Instant click-placement tools
    if (activeTool === 'sticky_note') {
      const id = uid('ann');
      onAddAnnotation({
        id,
        fileId,
        page: pageNumber,
        kind: 'sticky_note',
        x: clamp(pt.x - 0.02, 0.01, 0.94),
        y: clamp(pt.y - 0.02, 0.01, 0.94),
        w: 0.045,
        h: 0.036,
        color: activeColor,
        text: '',
        createdAt: nowIso(),
      });
      onSelectAnnotation(id);
      setOpenNoteId(id);
      return;
    }

    if (activeTool === 'textbox') {
      const id = uid('ann');
      onAddAnnotation({
        id,
        fileId,
        page: pageNumber,
        kind: 'textbox',
        x: clamp(pt.x, 0.02, 0.72),
        y: clamp(pt.y, 0.02, 0.9),
        w: 0.26,
        h: 0.06,
        color: activeColor === '#FDE047' ? '#1D1D1F' : activeColor,
        text: 'Add note…',
        createdAt: nowIso(),
      });
      onSelectAnnotation(id);
      return;
    }

    if (activeTool === 'stamp' && armedStamp) {
      const id = uid('ann');
      const w = armedStamp.label.length > 16 ? 0.34 : 0.24;
      const h = 0.062;
      onAddAnnotation({
        id,
        fileId,
        page: pageNumber,
        kind: 'stamp',
        x: clamp(pt.x - w / 2, 0.02, 1 - w - 0.02),
        y: clamp(pt.y - h / 2, 0.02, 1 - h - 0.02),
        w,
        h,
        color: armedStamp.color,
        stampLabel: armedStamp.label,
        createdAt: nowIso(),
      });
      onSelectAnnotation(id);
      return;
    }

    if (activeTool === 'signature' && armedSignature) {
      const id = uid('ann');
      const w = 0.24;
      const h = 0.08;
      onAddAnnotation({
        id,
        fileId,
        page: pageNumber,
        kind: 'signature',
        x: clamp(pt.x - w / 2, 0.02, 1 - w - 0.02),
        y: clamp(pt.y - h / 2, 0.02, 1 - h - 0.02),
        w,
        h,
        color: '#1E3A8A',
        text: armedSignature.kind === 'typed' ? armedSignature.text : armedSignature.label,
        strokes: armedSignature.kind === 'drawn' ? armedSignature.strokes : undefined,
        createdAt: nowIso(),
      });
      onSelectAnnotation(id);
      return;
    }

    // Freehand ink drawing
    if (activeTool === 'ink') {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      setLiveInkPoints([[pt.x, pt.y, e.pressure || 0.5]]);
      return;
    }

    // Drag-to-draw tools: highlight, underline, strikethrough, rect, arrow, redaction
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setLiveDragRect({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
  };

  const handleOverlayPointerMove = (e: React.PointerEvent) => {
    if (liveInkPoints) {
      const pt = getPageNormFromEvent(e);
      setLiveInkPoints((prev) => (prev ? [...prev, [pt.x, pt.y, e.pressure || 0.5]] : prev));
      return;
    }
    if (liveDragRect) {
      const pt = getPageNormFromEvent(e);
      setLiveDragRect((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : prev));
    }
  };

  const handleOverlayPointerUp = (e: React.PointerEvent) => {
    if (liveInkPoints) {
      const pts = liveInkPoints;
      setLiveInkPoints(null);
      if (pts.length >= 2) {
        let minX = 1;
        let minY = 1;
        let maxX = 0;
        let maxY = 0;
        for (const [x, y] of pts) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
        const stroke: SketchStroke = {
          id: uid('str'),
          tool: 'pen',
          color: activeColor,
          size: inkSize,
          opacity: 0.95,
          points: pts,
        };
        const id = uid('ann');
        onAddAnnotation({
          id,
          fileId,
          page: pageNumber,
          kind: 'ink',
          x: minX,
          y: minY,
          w: Math.max(0.01, maxX - minX),
          h: Math.max(0.01, maxY - minY),
          color: activeColor,
          strokes: [stroke],
          createdAt: nowIso(),
        });
        onSelectAnnotation(id);
      }
      return;
    }

    if (liveDragRect) {
      const drag = liveDragRect;
      setLiveDragRect(null);
      const dx = drag.curX - drag.startX;
      const dy = drag.curY - drag.startY;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.008) {
        // Click fallback for highlight/underline/strikethrough/redaction
        if (
          activeTool === 'highlight' ||
          activeTool === 'underline' ||
          activeTool === 'strikethrough' ||
          activeTool === 'redaction'
        ) {
          const id = uid('ann');
          onAddAnnotation({
            id,
            fileId,
            page: pageNumber,
            kind: activeTool,
            x: clamp(drag.startX - 0.12, 0.02, 0.74),
            y: clamp(drag.startY - 0.012, 0.02, 0.96),
            w: 0.24,
            h: 0.024,
            color: activeTool === 'redaction' ? '#000000' : activeColor,
            opacity: activeTool === 'highlight' ? 0.38 : 0.94,
            createdAt: nowIso(),
          });
          onSelectAnnotation(id);
        }
        return;
      }

      if (activeTool === 'arrow') {
        const id = uid('ann');
        onAddAnnotation({
          id,
          fileId,
          page: pageNumber,
          kind: 'arrow',
          x: drag.startX,
          y: drag.startY,
          w: dx,
          h: dy,
          color: activeColor === '#FDE047' ? '#DC2626' : activeColor,
          createdAt: nowIso(),
        });
        onSelectAnnotation(id);
        return;
      }

      const x = Math.min(drag.startX, drag.curX);
      const y = Math.min(drag.startY, drag.curY);
      const w = Math.max(0.012, Math.abs(dx));
      const h = Math.max(0.012, Math.abs(dy));

      if (
        activeTool === 'highlight' ||
        activeTool === 'underline' ||
        activeTool === 'strikethrough' ||
        activeTool === 'rect' ||
        activeTool === 'redaction'
      ) {
        const id = uid('ann');
        onAddAnnotation({
          id,
          fileId,
          page: pageNumber,
          kind: activeTool,
          x,
          y,
          w,
          h,
          color: activeTool === 'redaction' ? '#000000' : activeColor,
          opacity: activeTool === 'highlight' ? 0.38 : 0.95,
          createdAt: nowIso(),
        });
        onSelectAnnotation(id);
      }
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  // Capture native text selection on the aligned HTML text layer
  const handleTextMouseUp = () => {
    if (activeTool !== 'select') return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (!text) return;

    const range = sel.getRangeAt(0);
    const layer = textLayerRef.current;
    const outer = outerRef.current;
    if (!layer || !outer) return;
    if (
      !layer.contains(range.commonAncestorContainer) &&
      !layer.contains(range.startContainer)
    ) {
      return;
    }

    const outerRect = outer.getBoundingClientRect();
    const clientRects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 1 && r.height > 1,
    );
    if (clientRects.length === 0) return;

    const normRects: PdfNormalizedRect[] = clientRects.map((r) => {
      const p1 = clientPointToPageNorm(r.left, r.top, outerRect, rotation);
      const p2 = clientPointToPageNorm(r.right, r.bottom, outerRect, rotation);
      const minX = Math.min(p1.x, p2.x);
      const minY = Math.min(p1.y, p2.y);
      return {
        x: minX,
        y: minY,
        w: Math.max(0.005, Math.abs(p2.x - p1.x)),
        h: Math.max(0.008, Math.abs(p2.y - p1.y)),
      };
    });

    const firstRect = clientRects[0];
    onTextSelected({
      page: pageNumber,
      text,
      rects: normRects,
      anchorX: firstRect.left + firstRect.width / 2,
      anchorY: Math.max(58, firstRect.top - 10),
    });
  };

  const pageAnnotations = annotations.filter((a) => a.kind !== 'bookmark');

  const startMoving = (ann: PdfAnnotation, e: React.PointerEvent) => {
    if (activeTool !== 'select' && activeTool !== ann.kind) return;
    e.stopPropagation();
    onSelectAnnotation(ann.id);
    const pt = getPageNormFromEvent(e);
    setMovingAnn({
      id: ann.id,
      startNormX: pt.x,
      startNormY: pt.y,
      origX: ann.x,
      origY: ann.y,
    });
  };

  return (
    <div
      ref={(el) => {
        outerRef.current = el;
        pageRef?.(el);
      }}
      className="sq-page-outer"
      data-page={pageNumber}
      style={{ width: outerWidth, height: outerHeight }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onSelectAnnotation(null);
          setOpenNoteId(null);
        }
      }}
    >
      <div
        className="sq-page-inner"
        style={{
          width: pageWidth,
          height: pageHeight,
          transform: rotation ? `rotate(${rotation}deg)` : undefined,
        }}
      >
        {/* HiDPI PDF Canvas */}
        <div className="sq-page-canvas-wrap" data-dark-reading={darkReading}>
          {inView ? (
            <canvas ref={canvasRef} className="sq-page-canvas" />
          ) : (
            <div className="sq-page-placeholder br-tabular">Page {pageNumber}</div>
          )}
          {inView && !renderedOnce && (
            <div
              className="sq-page-placeholder br-tabular"
              style={{ position: 'absolute', inset: 0 }}
            >
              Rendering page {pageNumber}…
            </div>
          )}
        </div>

        {/* Selectable HTML Text Layer */}
        {pageText && (
          <div
            ref={textLayerRef}
            className="sq-text-layer"
            data-interactive={activeTool === 'select'}
            onMouseUp={handleTextMouseUp}
          >
            {pageText.spans.map((span, idx) => (
              <span
                key={idx}
                className="sq-text-span"
                style={{
                  left: `${span.x * 100}%`,
                  top: `${span.y * 100}%`,
                  width: `${span.w * 100}%`,
                  height: `${span.h * 100}%`,
                  fontSize: `${Math.max(4, span.fontSize * scale)}px`,
                }}
              >
                {span.str}
              </span>
            ))}
          </div>
        )}

        {/* Search Match Highlights */}
        {searchMatches.length > 0 && (
          <div className="sq-search-layer">
            {searchMatches.map((m) =>
              m.rects.map((r, ri) => (
                <div
                  key={`${m.matchIndex}-${ri}`}
                  className="sq-search-rect"
                  data-current={m.matchIndex === activeSearchMatchIndex}
                  style={{
                    left: `${r.x * 100}%`,
                    top: `${r.y * 100}%`,
                    width: `${r.w * 100}%`,
                    height: `${r.h * 100}%`,
                  }}
                />
              )),
            )}
          </div>
        )}

        {/* Interactive Annotations Overlay */}
        <div
          className="sq-ann-layer"
          data-drawing={isDrawingMode}
          onPointerDown={handleOverlayPointerDown}
          onPointerMove={handleOverlayPointerMove}
          onPointerUp={handleOverlayPointerUp}
        >
          {/* SVG layer for vector ink, arrows, and live drawing previews */}
          <svg
            className="sq-ann-svg"
            viewBox={`0 0 ${pageWidth} ${pageHeight}`}
            preserveAspectRatio="none"
          >
            {showAnnotations &&
              pageAnnotations.map((ann) => {
                if (ann.kind === 'ink' && ann.strokes) {
                  return (
                    <g key={ann.id}>
                      {ann.strokes.map((stroke) => {
                        const scaledPts = stroke.points.map(
                          ([px, py, p]): [number, number, number?] => [
                            px * pageWidth,
                            py * pageHeight,
                            p,
                          ],
                        );
                        const d = buildFreehandPath(
                          scaledPts,
                          Math.max(2, (stroke.size || 3) * scale),
                        );
                        return (
                          <path
                            key={stroke.id}
                            d={d}
                            fill={stroke.color === 'ink' ? '#1D1D1F' : stroke.color}
                            fillOpacity={stroke.opacity ?? 0.92}
                          />
                        );
                      })}
                    </g>
                  );
                }

                if (ann.kind === 'arrow') {
                  const x1 = ann.x * pageWidth;
                  const y1 = ann.y * pageHeight;
                  const x2 = (ann.x + ann.w) * pageWidth;
                  const y2 = (ann.y + ann.h) * pageHeight;
                  const angle = Math.atan2(y2 - y1, x2 - x1);
                  const headLen = Math.max(10, 12 * scale);
                  const lx = x2 + Math.cos(angle + Math.PI * 0.82) * headLen;
                  const ly = y2 + Math.sin(angle + Math.PI * 0.82) * headLen;
                  const rx = x2 + Math.cos(angle - Math.PI * 0.82) * headLen;
                  const ry = y2 + Math.sin(angle - Math.PI * 0.82) * headLen;
                  const sw = Math.max(2, 2.5 * scale);
                  return (
                    <g
                      key={ann.id}
                      stroke={ann.color}
                      strokeWidth={sw}
                      strokeLinecap="round"
                      style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectAnnotation(ann.id);
                      }}
                    >
                      <line x1={x1} y1={y1} x2={x2} y2={y2} />
                      <line x1={x2} y1={y2} x2={lx} y2={ly} />
                      <line x1={x2} y1={y2} x2={rx} y2={ry} />
                    </g>
                  );
                }
                return null;
              })}

            {/* Live ink stroke preview */}
            {liveInkPoints && liveInkPoints.length > 1 && (
              <path
                d={buildFreehandPath(
                  liveInkPoints.map(([px, py, p]): [number, number, number?] => [
                    px * pageWidth,
                    py * pageHeight,
                    p,
                  ]),
                  Math.max(2, inkSize * scale),
                )}
                fill={activeColor}
                fillOpacity={0.92}
              />
            )}

            {/* Live arrow preview */}
            {liveDragRect && activeTool === 'arrow' && (
              <line
                x1={liveDragRect.startX * pageWidth}
                y1={liveDragRect.startY * pageHeight}
                x2={liveDragRect.curX * pageWidth}
                y2={liveDragRect.curY * pageHeight}
                stroke={activeColor === '#FDE047' ? '#DC2626' : activeColor}
                strokeWidth={Math.max(2, 2.5 * scale)}
                strokeDasharray="6 4"
              />
            )}
          </svg>

          {/* Live rectangle / highlight / redaction preview */}
          {liveDragRect && activeTool !== 'arrow' && (
            <div
              style={{
                position: 'absolute',
                left: `${Math.min(liveDragRect.startX, liveDragRect.curX) * 100}%`,
                top: `${Math.min(liveDragRect.startY, liveDragRect.curY) * 100}%`,
                width: `${Math.abs(liveDragRect.curX - liveDragRect.startX) * 100}%`,
                height: `${Math.abs(liveDragRect.curY - liveDragRect.startY) * 100}%`,
                background:
                  activeTool === 'redaction'
                    ? 'rgba(0,0,0,0.85)'
                    : activeTool === 'highlight'
                      ? activeColor
                      : 'transparent',
                opacity: activeTool === 'highlight' ? 0.36 : 1,
                border:
                  activeTool === 'rect'
                    ? `2px solid ${activeColor}`
                    : activeTool === 'underline'
                      ? 'none'
                      : '1px dashed var(--accent)',
                borderBottom:
                  activeTool === 'underline' ? `2.5px solid ${activeColor}` : undefined,
                pointerEvents: 'none',
              }}
            />
          )}

          {/* HTML-positioned annotations */}
          {showAnnotations &&
            pageAnnotations.map((ann) => {
              if (ann.kind === 'ink' || ann.kind === 'arrow') return null;
              const isSelected = selectedAnnotationId === ann.id;
              const rects =
                ann.rects && ann.rects.length > 0
                  ? ann.rects
                  : [{ x: ann.x, y: ann.y, w: ann.w, h: ann.h }];

              if (
                ann.kind === 'highlight' ||
                ann.kind === 'underline' ||
                ann.kind === 'strikethrough'
              ) {
                return (
                  <React.Fragment key={ann.id}>
                    {rects.map((r, ri) => (
                      <div
                        key={ri}
                        className="sq-ann-item"
                        data-selected={isSelected && ri === 0}
                        title={ann.text}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectAnnotation(ann.id);
                        }}
                        style={{
                          left: `${r.x * 100}%`,
                          top: `${r.y * 100}%`,
                          width: `${r.w * 100}%`,
                          height: `${r.h * 100}%`,
                          background: ann.kind === 'highlight' ? ann.color : 'transparent',
                          opacity:
                            ann.kind === 'highlight'
                              ? darkReading
                                ? Math.min(0.36, ann.opacity ?? 0.34)
                                : (ann.opacity ?? 0.38)
                              : 1,
                          borderBottom:
                            ann.kind === 'underline' ? `2.5px solid ${ann.color}` : undefined,
                          display: ann.kind === 'strikethrough' ? 'flex' : undefined,
                          alignItems: ann.kind === 'strikethrough' ? 'center' : undefined,
                          mixBlendMode:
                            ann.kind === 'highlight'
                              ? darkReading
                                ? 'normal'
                                : 'multiply'
                              : undefined,
                        }}
                      >
                        {ann.kind === 'strikethrough' && (
                          <div
                            style={{
                              width: '100%',
                              height: 2.5,
                              background: ann.color,
                            }}
                          />
                        )}
                        {isSelected && ri === 0 && (
                          <button
                            type="button"
                            className="sq-ann-delete-chip"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteAnnotation(ann.id);
                            }}
                            title="Delete annotation"
                          >
                            <X size={11} />
                          </button>
                        )}
                      </div>
                    ))}
                  </React.Fragment>
                );
              }

              if (ann.kind === 'redaction') {
                return (
                  <div
                    key={ann.id}
                    className="sq-ann-item"
                    data-selected={isSelected}
                    style={{
                      left: `${ann.x * 100}%`,
                      top: `${ann.y * 100}%`,
                      width: `${ann.w * 100}%`,
                      height: `${ann.h * 100}%`,
                    }}
                    onPointerDown={(e) => startMoving(ann, e)}
                  >
                    <div className="sq-redaction-box" title="Redacted region (burns solid black)" />
                    {isSelected && (
                      <button
                        type="button"
                        className="sq-ann-delete-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteAnnotation(ann.id);
                        }}
                        title="Remove redaction"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                );
              }

              if (ann.kind === 'rect') {
                return (
                  <div
                    key={ann.id}
                    className="sq-ann-item"
                    data-selected={isSelected}
                    style={{
                      left: `${ann.x * 100}%`,
                      top: `${ann.y * 100}%`,
                      width: `${ann.w * 100}%`,
                      height: `${ann.h * 100}%`,
                      border: `2.5px solid ${ann.color}`,
                      borderRadius: 3,
                      cursor: 'move',
                    }}
                    onPointerDown={(e) => startMoving(ann, e)}
                  >
                    {isSelected && (
                      <button
                        type="button"
                        className="sq-ann-delete-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteAnnotation(ann.id);
                        }}
                        title="Delete rectangle"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                );
              }

              if (ann.kind === 'sticky_note') {
                const isOpen = openNoteId === ann.id;
                return (
                  <div
                    key={ann.id}
                    className="sq-ann-item"
                    data-selected={isSelected}
                    style={{
                      left: `${ann.x * 100}%`,
                      top: `${ann.y * 100}%`,
                      width: Math.max(26, ann.w * pageWidth),
                      height: Math.max(26, ann.h * pageHeight),
                    }}
                  >
                    <div
                      className="sq-sticky-pin"
                      style={{ background: ann.color || '#FBBF24' }}
                      title={ann.text || 'Sticky Note (click to edit)'}
                      onPointerDown={(e) => startMoving(ann, e)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectAnnotation(ann.id);
                        setOpenNoteId(isOpen ? null : ann.id);
                      }}
                    >
                      <MessageSquare size={13} />
                    </div>

                    {isSelected && (
                      <button
                        type="button"
                        className="sq-ann-delete-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteAnnotation(ann.id);
                        }}
                        title="Delete note"
                      >
                        <X size={11} />
                      </button>
                    )}

                    {isOpen && (
                      <div
                        className="sq-sticky-popover"
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            fontSize: 11,
                            fontWeight: 600,
                          }}
                        >
                          <span>Sticky Note · p.{pageNumber}</span>
                          <button
                            type="button"
                            onClick={() => setOpenNoteId(null)}
                            style={{ color: '#5c5b57' }}
                          >
                            <X size={12} />
                          </button>
                        </div>
                        <textarea
                          value={ann.text ?? ''}
                          placeholder="Write a note…"
                          autoFocus
                          onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                        />
                      </div>
                    )}
                  </div>
                );
              }

              if (ann.kind === 'textbox') {
                return (
                  <div
                    key={ann.id}
                    className="sq-ann-item"
                    data-selected={isSelected}
                    style={{
                      left: `${ann.x * 100}%`,
                      top: `${ann.y * 100}%`,
                      width: `${ann.w * 100}%`,
                      height: `${ann.h * 100}%`,
                      color: ann.color || '#1D1D1F',
                    }}
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).tagName !== 'TEXTAREA') {
                        startMoving(ann, e);
                      }
                    }}
                  >
                    <div className="sq-textbox-box" style={{ borderColor: ann.color }}>
                      <textarea
                        className="sq-textbox-input"
                        style={{ color: ann.color }}
                        value={ann.text ?? ''}
                        onFocus={() => onSelectAnnotation(ann.id)}
                        onChange={(e) => onUpdateAnnotation(ann.id, { text: e.target.value })}
                      />
                    </div>
                    {isSelected && (
                      <button
                        type="button"
                        className="sq-ann-delete-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteAnnotation(ann.id);
                        }}
                        title="Delete text box"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                );
              }

              if (ann.kind === 'stamp') {
                const fontSize = Math.max(9, Math.min(18, ann.h * pageHeight * 0.36));
                return (
                  <div
                    key={ann.id}
                    className="sq-ann-item"
                    data-selected={isSelected}
                    style={{
                      left: `${ann.x * 100}%`,
                      top: `${ann.y * 100}%`,
                      width: `${ann.w * 100}%`,
                      height: `${ann.h * 100}%`,
                    }}
                    onPointerDown={(e) => startMoving(ann, e)}
                  >
                    <div
                      className="sq-stamp-box"
                      style={{ color: ann.color, fontSize }}
                    >
                      {ann.stampLabel || ann.text || 'APPROVED'}
                    </div>
                    {isSelected && (
                      <button
                        type="button"
                        className="sq-ann-delete-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteAnnotation(ann.id);
                        }}
                        title="Delete stamp"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                );
              }

              if (ann.kind === 'signature') {
                const hasStrokes = ann.strokes && ann.strokes.length > 0;
                const vb = hasStrokes ? getSignatureViewBox(ann.strokes!) : null;
                return (
                  <div
                    key={ann.id}
                    className="sq-ann-item"
                    data-selected={isSelected}
                    style={{
                      left: `${ann.x * 100}%`,
                      top: `${ann.y * 100}%`,
                      width: `${ann.w * 100}%`,
                      height: `${ann.h * 100}%`,
                    }}
                    onPointerDown={(e) => startMoving(ann, e)}
                  >
                    <div className="sq-sig-box">
                      {hasStrokes && vb ? (
                        <svg
                          viewBox={`${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`}
                          style={{ width: '100%', height: '100%' }}
                        >
                          {ann.strokes!.map((s) => (
                            <path
                              key={s.id}
                              d={buildFreehandPath(s.points, s.size || 3.2)}
                              fill={s.color === 'ink' ? '#1E3A8A' : s.color}
                            />
                          ))}
                        </svg>
                      ) : (
                        <span
                          style={{
                            fontFamily: getSignatureFontCss('serif'),
                            fontStyle: 'italic',
                            fontSize: Math.max(14, ann.h * pageHeight * 0.56),
                            color: ann.color || '#1E3A8A',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {ann.text || 'Signature'}
                        </span>
                      )}
                    </div>
                    {isSelected && (
                      <button
                        type="button"
                        className="sq-ann-delete-chip"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteAnnotation(ann.id);
                        }}
                        title="Delete signature"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                );
              }

              return null;
            })}
        </div>
      </div>
    </div>
  );
}
