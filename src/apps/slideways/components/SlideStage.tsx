import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Copy,
  Group,
  Hand,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  Ungroup,
} from 'lucide-react';
import { clamp, type Slide, type SlideElement, type SlideThemeId } from '@/core';
import {
  computeResizeRect,
  computeRotationAngle,
  computeSmartSnap,
  expandSelectionWithGroups,
  getSelectionBounds,
  normalizeMarquee,
  rectsIntersect,
} from '../geometry';
import {
  SLIDE_THEMES,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  type DistancePill,
  type MarqueeRect,
  type ResizeHandleDir,
  type SmartGuide,
  type ZoomMode,
} from '../types';
import { SlideElementView } from './SlideElementView';
import { getSlideBackgroundStyle } from './SlideRenderer';

const RESIZE_HANDLES: { dir: ResizeHandleDir; xPct: number; yPct: number; cursor: string }[] = [
  { dir: 'nw', xPct: 0, yPct: 0, cursor: 'nwse-resize' },
  { dir: 'n', xPct: 50, yPct: 0, cursor: 'ns-resize' },
  { dir: 'ne', xPct: 100, yPct: 0, cursor: 'nesw-resize' },
  { dir: 'e', xPct: 100, yPct: 50, cursor: 'ew-resize' },
  { dir: 'se', xPct: 100, yPct: 100, cursor: 'nwse-resize' },
  { dir: 's', xPct: 50, yPct: 100, cursor: 'ns-resize' },
  { dir: 'sw', xPct: 0, yPct: 100, cursor: 'nesw-resize' },
  { dir: 'w', xPct: 0, yPct: 50, cursor: 'ew-resize' },
];

export interface SlideStageProps {
  slide: Slide;
  slideIndex: number;
  totalSlides: number;
  theme: SlideThemeId;
  selectedIds: Set<string>;
  editingId: string | null;
  zoomMode: ZoomMode;
  onZoomModeChange: (mode: ZoomMode) => void;
  onSelectIds: (ids: Set<string>) => void;
  onSetEditingId: (id: string | null) => void;
  /** Committed ONCE on pointerup or discrete edit so filmstrip NEVER thrashes at 60Hz */
  onCommitElementPatches: (patches: Record<string, Partial<SlideElement>>, pushHistory?: boolean) => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
  onReorderZ: (op: 'front' | 'back' | 'forward' | 'backward') => void;
  onRefreshLinkedChart: (elementId: string) => void;
  refreshingChartId: string | null;
  onOpenImagePicker: (elementId: string) => void;
}

type DragSession =
  | {
      kind: 'move';
      clickedId: string;
      wasAlreadySelected: boolean;
      startClientX: number;
      startClientY: number;
      startRects: Record<string, { x: number; y: number; w: number; h: number }>;
      movingBounds: { x: number; y: number; w: number; h: number };
      others: SlideElement[];
      moved: boolean;
    }
  | {
      kind: 'resize';
      elementId: string;
      handle: ResizeHandleDir;
      startClientX: number;
      startClientY: number;
      startRect: { x: number; y: number; w: number; h: number };
      rotation: number;
      moved: boolean;
    }
  | {
      kind: 'rotate';
      elementId: string;
      centerStageX: number;
      centerStageY: number;
      moved: boolean;
    }
  | {
      kind: 'marquee';
      startStageX: number;
      startStageY: number;
      additive: boolean;
      baseSelected: Set<string>;
    }
  | {
      kind: 'pan';
      startClientX: number;
      startClientY: number;
      startPanX: number;
      startPanY: number;
    };

export function SlideStage({
  slide,
  slideIndex,
  totalSlides,
  theme,
  selectedIds,
  editingId,
  zoomMode,
  onZoomModeChange,
  onSelectIds,
  onSetEditingId,
  onCommitElementPatches,
  onDuplicateSelected,
  onDeleteSelected,
  onGroupSelected,
  onUngroupSelected,
  onReorderZ,
  onRefreshLinkedChart,
  refreshingChartId,
  onOpenImagePicker,
}: SlideStageProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const [viewportSize, setViewportSize] = useState({ width: 960, height: 560 });
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [spaceHeld, setSpaceHeld] = useState(false);

  // Local 60 FPS transient interaction state (NEVER touches parent deck until pointerup!)
  const [transient, setTransient] = useState<Record<string, Partial<SlideElement>> | null>(null);
  const transientRef = useRef<Record<string, Partial<SlideElement>> | null>(null);
  const [guides, setGuides] = useState<SmartGuide[]>([]);
  const [distances, setDistances] = useState<DistancePill[]>([]);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const [rotatingAngle, setRotatingAngle] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

  const sessionRef = useRef<DragSession | null>(null);

  const palette = SLIDE_THEMES[theme] ?? SLIDE_THEMES.minimal_light;
  const accent = slide.accentOverride || palette.accent;
  const bgStyle = getSlideBackgroundStyle(slide, theme);

  // Measure viewport to compute responsive Fit scale
  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const update = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ width: rect.width, height: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  // Track Spacebar for Space+Drag canvas panning
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !editingId) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && !(e.target as HTMLElement | null)?.isContentEditable) {
          setSpaceHeld(true);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceHeld(false);
    };
    const onBlur = () => setSpaceHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [editingId]);

  // Reset pan when switching back to fit
  useEffect(() => {
    if (zoomMode === 'fit') {
      setPan({ x: 0, y: 0 });
    }
  }, [zoomMode]);

  // Dismiss context menu on global click
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [contextMenu]);

  const fitScale = useMemo(() => {
    const availW = Math.max(240, viewportSize.width - 72);
    const availH = Math.max(160, viewportSize.height - 72);
    return clamp(Math.min(availW / STAGE_WIDTH, availH / STAGE_HEIGHT), 0.25, 1.35);
  }, [viewportSize]);

  const scale = zoomMode === 'fit' ? fitScale : zoomMode;

  const clientToStage = useCallback(
    (clientX: number, clientY: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0) return { x: 0, y: 0 };
      return {
        x: ((clientX - rect.left) / rect.width) * STAGE_WIDTH,
        y: ((clientY - rect.top) / rect.height) * STAGE_HEIGHT,
      };
    },
    [],
  );

  // Merge slide elements with local transient transforms for 60Hz rendering
  const renderedElements = useMemo(() => {
    if (!transient) return slide.elements;
    return slide.elements.map((el) => {
      const patch = transient[el.id];
      return patch ? { ...el, ...patch } : el;
    });
  }, [slide.elements, transient]);

  const selectedElements = useMemo(
    () => renderedElements.filter((e) => selectedIds.has(e.id)),
    [renderedElements, selectedIds],
  );

  const selectionBounds = useMemo(
    () => getSelectionBounds(renderedElements, selectedIds),
    [renderedElements, selectedIds],
  );

  const hasGroupSelected = useMemo(
    () => selectedElements.some((el) => Boolean(el.groupId)),
    [selectedElements],
  );

  const clearTransient = useCallback(() => {
    transientRef.current = null;
    setTransient(null);
    setGuides([]);
    setDistances([]);
    setMarquee(null);
    setRotatingAngle(null);
  }, []);

  // Global pointermove / pointerup listeners for rock-solid drag/resize/rotate/marquee/pan
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const session = sessionRef.current;
      if (!session) return;

      if (session.kind === 'pan') {
        setPan({
          x: session.startPanX + (e.clientX - session.startClientX),
          y: session.startPanY + (e.clientY - session.startClientY),
        });
        return;
      }

      if (session.kind === 'move') {
        const rawDx = (e.clientX - session.startClientX) / scale;
        const rawDy = (e.clientY - session.startClientY) / scale;
        if (!session.moved && Math.hypot(rawDx, rawDy) < 2) return;
        session.moved = true;

        let dx = rawDx;
        let dy = rawDy;
        if (e.shiftKey) {
          // Shift constrains drag to horizontal or vertical axis
          if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }

        const candidateBounds = {
          x: session.movingBounds.x + dx,
          y: session.movingBounds.y + dy,
          w: session.movingBounds.w,
          h: session.movingBounds.h,
        };

        // Hold Alt to temporarily disable snapping
        const snap = e.altKey
          ? { dx: 0, dy: 0, guides: [], distances: [] }
          : computeSmartSnap(candidateBounds, session.others);

        const finalDx = Math.round(dx + snap.dx);
        const finalDy = Math.round(dy + snap.dy);

        const patches: Record<string, Partial<SlideElement>> = {};
        for (const [id, rect] of Object.entries(session.startRects)) {
          patches[id] = { x: rect.x + finalDx, y: rect.y + finalDy };
        }
        transientRef.current = patches;
        setTransient(patches);
        setGuides(snap.guides);
        setDistances(snap.distances);
        return;
      }

      if (session.kind === 'resize') {
        const dx = (e.clientX - session.startClientX) / scale;
        const dy = (e.clientY - session.startClientY) / scale;
        session.moved = true;
        const nextRect = computeResizeRect(
          session.startRect,
          session.handle,
          dx,
          dy,
          e.shiftKey,
          session.rotation,
        );
        const patches = { [session.elementId]: nextRect };
        transientRef.current = patches;
        setTransient(patches);
        return;
      }

      if (session.kind === 'rotate') {
        const pt = clientToStage(e.clientX, e.clientY);
        const deg = computeRotationAngle(
          session.centerStageX,
          session.centerStageY,
          pt.x,
          pt.y,
          e.shiftKey,
        );
        session.moved = true;
        setRotatingAngle(deg);
        const patches = { [session.elementId]: { rotation: deg } };
        transientRef.current = patches;
        setTransient(patches);
        return;
      }

      if (session.kind === 'marquee') {
        const pt = clientToStage(e.clientX, e.clientY);
        const rect = normalizeMarquee(session.startStageX, session.startStageY, pt.x, pt.y);
        setMarquee(rect);
        const hits = new Set<string>(session.additive ? session.baseSelected : []);
        for (const el of slide.elements) {
          if (rectsIntersect(rect, { x: el.x, y: el.y, w: el.w, h: el.h })) {
            hits.add(el.id);
          }
        }
        onSelectIds(expandSelectionWithGroups(slide.elements, hits));
      }
    };

    const handlePointerUp = () => {
      const session = sessionRef.current;
      if (!session) return;
      sessionRef.current = null;

      if (
        (session.kind === 'move' || session.kind === 'resize' || session.kind === 'rotate') &&
        session.moved &&
        transientRef.current
      ) {
        onCommitElementPatches(transientRef.current, true);
      } else if (session.kind === 'move' && !session.moved && session.wasAlreadySelected) {
        const clicked = slide.elements.find((e) => e.id === session.clickedId);
        if (
          clicked &&
          (clicked.kind === 'heading' || clicked.kind === 'text') &&
          !clicked.content.trim()
        ) {
          onSetEditingId(clicked.id);
        }
      }
      clearTransient();
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [clearTransient, clientToStage, onCommitElementPatches, onSelectIds, onSetEditingId, scale, slide.elements]);

  const handleViewportPointerDown = (e: React.PointerEvent) => {
    setContextMenu(null);
    // Middle click or Space+Drag pans the canvas
    if (e.button === 1 || (spaceHeld && e.button === 0)) {
      e.preventDefault();
      sessionRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      };
      return;
    }

    if (e.button !== 0) return;

    // Empty stage or surround click starts Marquee Box Select
    onSetEditingId(null);
    const pt = clientToStage(e.clientX, e.clientY);
    if (!e.shiftKey) {
      onSelectIds(new Set());
    }
    sessionRef.current = {
      kind: 'marquee',
      startStageX: pt.x,
      startStageY: pt.y,
      additive: e.shiftKey,
      baseSelected: new Set(selectedIds),
    };
  };

  const handleElementPointerDown = (e: React.PointerEvent, el: SlideElement) => {
    setContextMenu(null);
    if (spaceHeld || e.button === 1) return; // Let viewport pan handle it
    if (editingId === el.id) {
      e.stopPropagation();
      return;
    }
    if (e.button !== 0) return;

    e.stopPropagation();
    onSetEditingId(null);

    let nextSelected: Set<string>;
    if (e.shiftKey) {
      nextSelected = new Set(selectedIds);
      const groupMembers = expandSelectionWithGroups(slide.elements, [el.id]);
      if (nextSelected.has(el.id)) {
        for (const gid of groupMembers) nextSelected.delete(gid);
      } else {
        for (const gid of groupMembers) nextSelected.add(gid);
      }
      onSelectIds(nextSelected);
    } else if (selectedIds.has(el.id)) {
      nextSelected = selectedIds;
    } else {
      nextSelected = expandSelectionWithGroups(slide.elements, [el.id]);
      onSelectIds(nextSelected);
    }

    const startRects: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const item of slide.elements) {
      if (nextSelected.has(item.id)) {
        startRects[item.id] = { x: item.x, y: item.y, w: item.w, h: item.h };
      }
    }
    const movingBounds = getSelectionBounds(slide.elements, nextSelected);
    if (!movingBounds) return;

    const wasAlreadySelected = selectedIds.size === 1 && selectedIds.has(el.id);

    sessionRef.current = {
      kind: 'move',
      clickedId: el.id,
      wasAlreadySelected,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startRects,
      movingBounds,
      others: slide.elements.filter((item) => !nextSelected.has(item.id)),
      moved: false,
    };
  };

  const handleResizePointerDown = (
    e: React.PointerEvent,
    el: SlideElement,
    dir: ResizeHandleDir,
  ) => {
    e.stopPropagation();
    e.preventDefault();
    sessionRef.current = {
      kind: 'resize',
      elementId: el.id,
      handle: dir,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startRect: { x: el.x, y: el.y, w: el.w, h: el.h },
      rotation: el.rotation ?? 0,
      moved: false,
    };
  };

  const handleRotatePointerDown = (e: React.PointerEvent, el: SlideElement) => {
    e.stopPropagation();
    e.preventDefault();
    sessionRef.current = {
      kind: 'rotate',
      elementId: el.id,
      centerStageX: el.x + el.w / 2,
      centerStageY: el.y + el.h / 2,
      moved: false,
    };
    setRotatingAngle(el.rotation ?? 0);
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const steps: ZoomMode[] = [0.5, 0.75, 1, 1.5];
    const currentNum = scale;
    if (e.deltaY < 0) {
      const next = steps.find((s) => typeof s === 'number' && s > currentNum + 0.02);
      if (next) onZoomModeChange(next);
    } else {
      const prev = [...steps].reverse().find((s) => typeof s === 'number' && s < currentNum - 0.02);
      if (prev) onZoomModeChange(prev);
      else onZoomModeChange('fit');
    }
  };

  const stepZoom = (dir: 1 | -1) => {
    const steps: number[] = [0.5, 0.75, 1, 1.5];
    const current = scale;
    if (dir === 1) {
      const next = steps.find((s) => s > current + 0.03) ?? 1.5;
      onZoomModeChange(next as ZoomMode);
    } else {
      const prev = [...steps].reverse().find((s) => s < current - 0.03) ?? 0.5;
      onZoomModeChange(prev as ZoomMode);
    }
  };

  const singleSelected = selectedElements.length === 1 ? selectedElements[0] : null;
  const invScale = 1 / Math.max(0.35, scale);

  return (
    <div
      ref={viewportRef}
      className={`sw-stage-viewport ${spaceHeld ? 'is-pan-cursor' : ''}`}
      onPointerDown={handleViewportPointerDown}
      onWheel={handleWheel}
    >
      <div
        className="sw-stage-transform-shell"
        style={{
          width: STAGE_WIDTH * scale,
          height: STAGE_HEIGHT * scale,
          transform: `translate(${pan.x}px, ${pan.y}px)`,
        }}
      >
        <div
          ref={stageRef}
          className="sw-stage-canvas"
          style={{
            width: STAGE_WIDTH,
            height: STAGE_HEIGHT,
            transform: `scale(${scale})`,
            ...bgStyle,
            color: palette.ink,
          }}
        >
          {/* Slide Elements */}
          {renderedElements.map((el) => {
            const isSel = selectedIds.has(el.id);
            const isEdit = editingId === el.id;
            const buildNum = el.buildOrder ?? 0;

            return (
              <div
                key={el.id}
                className={`sw-stage-el ${isSel ? 'is-selected' : ''} ${isEdit ? 'is-editing' : ''}`}
                style={{
                  left: el.x,
                  top: el.y,
                  width: el.w,
                  height: el.h,
                  opacity: (el.opacity ?? 100) / 100,
                  transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                }}
                onPointerDown={(e) => handleElementPointerDown(e, el)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (
                    el.kind === 'heading' ||
                    el.kind === 'text' ||
                    el.kind === 'bullet_list' ||
                    el.kind === 'rounded_card' ||
                    el.kind === 'metric_card' ||
                    el.kind === 'pill_badge' ||
                    el.kind === 'circle' ||
                    el.kind === 'code'
                  ) {
                    onSelectIds(new Set([el.id]));
                    onSetEditingId(el.id);
                  } else if (el.kind === 'image') {
                    onOpenImagePicker(el.id);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!selectedIds.has(el.id)) {
                    onSelectIds(expandSelectionWithGroups(slide.elements, [el.id]));
                  }
                  setContextMenu({ x: e.clientX, y: e.clientY });
                }}
              >
                <SlideElementView
                  element={el}
                  palette={palette}
                  accent={accent}
                  isSelected={isSel}
                  isEditing={isEdit}
                  interactive={true}
                  onUpdate={(patch) => onCommitElementPatches({ [el.id]: patch }, false)}
                  onFinishEdit={() => onSetEditingId(null)}
                  onRefreshLinkedChart={onRefreshLinkedChart}
                  refreshingChart={refreshingChartId === el.id}
                  onOpenImagePicker={onOpenImagePicker}
                />

                {buildNum > 0 && !isEdit && (
                  <span
                    className="sw-build-badge br-tabular"
                    style={{ transform: `scale(${invScale})`, transformOrigin: 'top left' }}
                    title={`Click build step ${buildNum}`}
                  >
                    {buildNum}
                  </span>
                )}

                {/* Single-element 8 Resize Handles + Rotation Handle */}
                {singleSelected?.id === el.id && !isEdit && (
                  <>
                    <div
                      className="sw-selection-ring"
                      style={{ borderWidth: Math.max(1.2, 1.8 * invScale) }}
                    />
                    {RESIZE_HANDLES.map((h) => (
                      <div
                        key={h.dir}
                        className="sw-resize-handle"
                        style={{
                          left: `${h.xPct}%`,
                          top: `${h.yPct}%`,
                          cursor: h.cursor,
                          transform: `translate(-50%, -50%) scale(${invScale})`,
                        }}
                        onPointerDown={(e) => handleResizePointerDown(e, el, h.dir)}
                      />
                    ))}

                    {/* Rotation Stem & Handle */}
                    <div
                      className="sw-rotate-stem"
                      style={{
                        height: 24 * invScale,
                        top: -24 * invScale,
                        width: Math.max(1.2, 1.5 * invScale),
                      }}
                    />
                    <button
                      type="button"
                      className="sw-rotate-handle"
                      title="Drag to rotate (Hold Shift for 15° snap)"
                      aria-label="Rotate element"
                      style={{
                        top: -28 * invScale,
                        transform: `translate(-50%, -50%) scale(${invScale})`,
                      }}
                      onPointerDown={(e) => handleRotatePointerDown(e, el)}
                    />
                    {rotatingAngle !== null && (
                      <div
                        className="sw-rotate-pill br-tabular"
                        style={{
                          top: -54 * invScale,
                          transform: `translate(-50%, -50%) scale(${invScale})`,
                        }}
                      >
                        {rotatingAngle}°
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}

          {/* Multi-select Group Bounding Frame */}
          {selectedElements.length > 1 && selectionBounds && (
            <div
              className="sw-multi-bounds"
              style={{
                left: selectionBounds.x,
                top: selectionBounds.y,
                width: selectionBounds.w,
                height: selectionBounds.h,
                borderWidth: Math.max(1.2, 1.6 * invScale),
              }}
            >
              <span
                className="sw-multi-badge br-tabular"
                style={{ transform: `scale(${invScale})`, transformOrigin: 'bottom left' }}
              >
                {hasGroupSelected ? 'Grouped · ' : ''}
                {selectedElements.length} selected
              </span>
            </div>
          )}

          {/* Smart Guides & Distance Pills Overlay */}
          {(guides.length > 0 || distances.length > 0) && (
            <svg
              className="sw-guides-svg"
              viewBox={`0 0 ${STAGE_WIDTH} ${STAGE_HEIGHT}`}
              width={STAGE_WIDTH}
              height={STAGE_HEIGHT}
            >
              {guides.map((g, idx) =>
                g.axis === 'x' ? (
                  <line
                    key={idx}
                    x1={g.position}
                    y1={g.start}
                    x2={g.position}
                    y2={g.end}
                    stroke={g.kind === 'center' ? '#F59E0B' : '#EC4899'}
                    strokeWidth={1.3 * invScale}
                    strokeDasharray={g.kind === 'center' ? `${4 * invScale} ${3 * invScale}` : undefined}
                  />
                ) : (
                  <line
                    key={idx}
                    x1={g.start}
                    y1={g.position}
                    x2={g.end}
                    y2={g.position}
                    stroke={g.kind === 'center' ? '#F59E0B' : '#EC4899'}
                    strokeWidth={1.3 * invScale}
                    strokeDasharray={g.kind === 'center' ? `${4 * invScale} ${3 * invScale}` : undefined}
                  />
                ),
              )}

              {distances.map((d, idx) => {
                const mx = (d.x1 + d.x2) / 2;
                const my = (d.y1 + d.y2) / 2;
                const pillW = 36 * invScale;
                const pillH = 18 * invScale;
                return (
                  <g key={idx}>
                    <line
                      x1={d.x1}
                      y1={d.y1}
                      x2={d.x2}
                      y2={d.y2}
                      stroke="#EC4899"
                      strokeWidth={1.2 * invScale}
                    />
                    <rect
                      x={mx - pillW / 2}
                      y={my - pillH / 2}
                      width={pillW}
                      height={pillH}
                      rx={4 * invScale}
                      fill="#EC4899"
                    />
                    <text
                      x={mx}
                      y={my + 3.5 * invScale}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize={10 * invScale}
                      fontWeight={600}
                      fontFamily="var(--font-mono)"
                    >
                      {d.distance}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}

          {/* Marquee Box Select */}
          {marquee && marquee.w > 2 && marquee.h > 2 && (
            <div
              className="sw-marquee-box"
              style={{
                left: marquee.x,
                top: marquee.y,
                width: marquee.w,
                height: marquee.h,
              }}
            />
          )}

          {/* Slide Page Number Badge */}
          <div className="sw-slide-page-num br-tabular" style={{ color: palette.muted }}>
            {slideIndex + 1} / {totalSlides}
          </div>
        </div>
      </div>

      {/* Floating Bottom-Right Zoom & Pan Pill */}
      <div
        className="sw-zoom-pill"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {(pan.x !== 0 || pan.y !== 0) && (
          <button
            type="button"
            className="sw-zoom-btn"
            title="Reset Pan"
            onClick={() => setPan({ x: 0, y: 0 })}
          >
            <RotateCcw size={12} />
          </button>
        )}
        <button
          type="button"
          className="sw-zoom-btn"
          data-active={zoomMode === 'fit'}
          title="Fit stage to window"
          onClick={() => {
            onZoomModeChange('fit');
            setPan({ x: 0, y: 0 });
          }}
        >
          <Maximize2 size={12} /> Fit
        </button>
        <button
          type="button"
          className="sw-zoom-btn"
          title="Zoom out"
          onClick={() => stepZoom(-1)}
        >
          <Minus size={12} />
        </button>
        <span className="sw-zoom-pct br-tabular">{Math.round(scale * 100)}%</span>
        <button
          type="button"
          className="sw-zoom-btn"
          title="Zoom in"
          onClick={() => stepZoom(1)}
        >
          <Plus size={12} />
        </button>
        <span className="sw-zoom-hint" title="Hold Space and drag to pan">
          <Hand size={11} /> Space
        </span>
      </div>

      {/* Context Menu on Right-Click */}
      {contextMenu && selectedElements.length > 0 && (
        <div
          className="sw-context-menu"
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 210),
            top: Math.min(contextMenu.y, window.innerHeight - 280),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="br-menu-item"
            onClick={() => {
              onDuplicateSelected();
              setContextMenu(null);
            }}
          >
            <span className="br-menu-item-left">
              <Copy size={13} /> Duplicate
            </span>
            <span className="br-kbd">⌘D</span>
          </button>
          <div className="br-menu-sep" />
          <button
            type="button"
            className="br-menu-item"
            onClick={() => {
              onReorderZ('front');
              setContextMenu(null);
            }}
          >
            <span className="br-menu-item-left">
              <ArrowUpToLine size={13} /> Bring to Front
            </span>
          </button>
          <button
            type="button"
            className="br-menu-item"
            onClick={() => {
              onReorderZ('forward');
              setContextMenu(null);
            }}
          >
            <span className="br-menu-item-left">
              <ArrowUp size={13} /> Bring Forward
            </span>
          </button>
          <button
            type="button"
            className="br-menu-item"
            onClick={() => {
              onReorderZ('backward');
              setContextMenu(null);
            }}
          >
            <span className="br-menu-item-left">
              <ArrowDown size={13} /> Send Backward
            </span>
          </button>
          <button
            type="button"
            className="br-menu-item"
            onClick={() => {
              onReorderZ('back');
              setContextMenu(null);
            }}
          >
            <span className="br-menu-item-left">
              <ArrowDownToLine size={13} /> Send to Back
            </span>
          </button>
          {(selectedElements.length >= 2 || hasGroupSelected) && (
            <>
              <div className="br-menu-sep" />
              {selectedElements.length >= 2 && (
                <button
                  type="button"
                  className="br-menu-item"
                  onClick={() => {
                    onGroupSelected();
                    setContextMenu(null);
                  }}
                >
                  <span className="br-menu-item-left">
                    <Group size={13} /> Group
                  </span>
                  <span className="br-kbd">⌘G</span>
                </button>
              )}
              {hasGroupSelected && (
                <button
                  type="button"
                  className="br-menu-item"
                  onClick={() => {
                    onUngroupSelected();
                    setContextMenu(null);
                  }}
                >
                  <span className="br-menu-item-left">
                    <Ungroup size={13} /> Ungroup
                  </span>
                  <span className="br-kbd">⌘⇧G</span>
                </button>
              )}
            </>
          )}
          <div className="br-menu-sep" />
          <button
            type="button"
            className="br-menu-item br-menu-item-danger"
            onClick={() => {
              onDeleteSelected();
              setContextMenu(null);
            }}
          >
            <span className="br-menu-item-left">
              <Trash2 size={13} /> Delete
            </span>
            <span className="br-kbd">Del</span>
          </button>
        </div>
      )}
    </div>
  );
}
