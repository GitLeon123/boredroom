import type { SlideElement } from '@/core';
import {
  MIN_EL_H,
  MIN_EL_W,
  SNAP_THRESHOLD,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  type AlignOp,
  type DistancePill,
  type MarqueeRect,
  type ResizeHandleDir,
  type SmartGuide,
} from './types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function getSelectionBounds(elements: SlideElement[], selectedIds: Set<string>): Rect | null {
  const sel = elements.filter((e) => selectedIds.has(e.id));
  if (sel.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of sel) {
    if (el.x < minX) minX = el.x;
    if (el.y < minY) minY = el.y;
    if (el.x + el.w > maxX) maxX = el.x + el.w;
    if (el.y + el.h > maxY) maxY = el.y + el.h;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function normalizeMarquee(x1: number, y1: number, x2: number, y2: number): MarqueeRect {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

export function expandSelectionWithGroups(elements: SlideElement[], seedIds: Iterable<string>): Set<string> {
  const out = new Set<string>(seedIds);
  const groupIds = new Set<string>();
  for (const el of elements) {
    if (out.has(el.id) && el.groupId) {
      groupIds.add(el.groupId);
    }
  }
  if (groupIds.size > 0) {
    for (const el of elements) {
      if (el.groupId && groupIds.has(el.groupId)) {
        out.add(el.id);
      }
    }
  }
  return out;
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: SmartGuide[];
  distances: DistancePill[];
}

export function computeSmartSnap(
  moving: Rect,
  others: SlideElement[],
  threshold = SNAP_THRESHOLD,
): SnapResult {
  const guides: SmartGuide[] = [];
  const distances: DistancePill[] = [];

  const mLeft = moving.x;
  const mCenterX = moving.x + moving.w / 2;
  const mRight = moving.x + moving.w;
  const mTop = moving.y;
  const mCenterY = moving.y + moving.h / 2;
  const mBottom = moving.y + moving.h;

  // Candidate X snaps: stage center + safe margins + sibling edges/centers
  let bestDx = 0;
  let bestDistX = threshold + 0.001;
  let snappedXPos: number | null = null;
  let snappedXKind: SmartGuide['kind'] = 'edge';
  let snappedXSpan: [number, number] = [0, STAGE_HEIGHT];

  const testX = (
    movingVal: number,
    targetVal: number,
    kind: SmartGuide['kind'],
    spanStart: number,
    spanEnd: number,
  ) => {
    const diff = targetVal - movingVal;
    const dist = Math.abs(diff);
    if (dist < bestDistX) {
      bestDistX = dist;
      bestDx = diff;
      snappedXPos = targetVal;
      snappedXKind = kind;
      snappedXSpan = [spanStart, spanEnd];
    }
  };

  // Stage center X
  testX(mCenterX, STAGE_WIDTH / 2, 'center', 0, STAGE_HEIGHT);
  // Stage edges & safe margin
  testX(mLeft, 0, 'edge', 0, STAGE_HEIGHT);
  testX(mRight, STAGE_WIDTH, 'edge', 0, STAGE_HEIGHT);
  testX(mLeft, 48, 'edge', 0, STAGE_HEIGHT);
  testX(mRight, STAGE_WIDTH - 48, 'edge', 0, STAGE_HEIGHT);

  for (const o of others) {
    const oLeft = o.x;
    const oCenterX = o.x + o.w / 2;
    const oRight = o.x + o.w;
    const spanStart = Math.min(mTop, o.y) - 12;
    const spanEnd = Math.max(mBottom, o.y + o.h) + 12;

    testX(mLeft, oLeft, 'edge', spanStart, spanEnd);
    testX(mLeft, oRight, 'edge', spanStart, spanEnd);
    testX(mRight, oLeft, 'edge', spanStart, spanEnd);
    testX(mRight, oRight, 'edge', spanStart, spanEnd);
    testX(mCenterX, oCenterX, 'center', spanStart, spanEnd);
  }

  // Candidate Y snaps
  let bestDy = 0;
  let bestDistY = threshold + 0.001;
  let snappedYPos: number | null = null;
  let snappedYKind: SmartGuide['kind'] = 'edge';
  let snappedYSpan: [number, number] = [0, STAGE_WIDTH];

  const testY = (
    movingVal: number,
    targetVal: number,
    kind: SmartGuide['kind'],
    spanStart: number,
    spanEnd: number,
  ) => {
    const diff = targetVal - movingVal;
    const dist = Math.abs(diff);
    if (dist < bestDistY) {
      bestDistY = dist;
      bestDy = diff;
      snappedYPos = targetVal;
      snappedYKind = kind;
      snappedYSpan = [spanStart, spanEnd];
    }
  };

  testY(mCenterY, STAGE_HEIGHT / 2, 'center', 0, STAGE_WIDTH);
  testY(mTop, 0, 'edge', 0, STAGE_WIDTH);
  testY(mBottom, STAGE_HEIGHT, 'edge', 0, STAGE_WIDTH);
  testY(mTop, 36, 'edge', 0, STAGE_WIDTH);
  testY(mBottom, STAGE_HEIGHT - 36, 'edge', 0, STAGE_WIDTH);

  for (const o of others) {
    const oTop = o.y;
    const oCenterY = o.y + o.h / 2;
    const oBottom = o.y + o.h;
    const spanStart = Math.min(mLeft, o.x) - 12;
    const spanEnd = Math.max(mRight, o.x + o.w) + 12;

    testY(mTop, oTop, 'edge', spanStart, spanEnd);
    testY(mTop, oBottom, 'edge', spanStart, spanEnd);
    testY(mBottom, oTop, 'edge', spanStart, spanEnd);
    testY(mBottom, oBottom, 'edge', spanStart, spanEnd);
    testY(mCenterY, oCenterY, 'center', spanStart, spanEnd);
  }

  // Equal-spacing snap on X when between/adjacent to 2 horizontally ordered siblings
  const snappedRect: Rect = {
    x: moving.x + bestDx,
    y: moving.y + bestDy,
    w: moving.w,
    h: moving.h,
  };

  // Detect nearest horizontal neighbors overlapping vertically to display crisp distance pills
  const vertOverlapping = others.filter(
    (o) => o.y < snappedRect.y + snappedRect.h && o.y + o.h > snappedRect.y,
  );
  const leftNeighbors = vertOverlapping
    .filter((o) => o.x + o.w <= snappedRect.x + 1)
    .sort((a, b) => b.x + b.w - (a.x + a.w));
  const rightNeighbors = vertOverlapping
    .filter((o) => o.x >= snappedRect.x + snappedRect.w - 1)
    .sort((a, b) => a.x - b.x);

  const nearestLeft = leftNeighbors[0];
  const nearestRight = rightNeighbors[0];

  // If centered between left and right neighbors within threshold, snap to exact equal gap!
  if (nearestLeft && nearestRight && snappedXPos === null) {
    const leftEdge = nearestLeft.x + nearestLeft.w;
    const rightEdge = nearestRight.x;
    const avail = rightEdge - leftEdge - moving.w;
    if (avail >= 4) {
      const idealX = leftEdge + avail / 2;
      const diff = idealX - moving.x;
      if (Math.abs(diff) <= threshold) {
        bestDx = diff;
        snappedRect.x = idealX;
        const gap = Math.round(avail / 2);
        const midY = snappedRect.y + snappedRect.h / 2;
        distances.push(
          { axis: 'x', x1: leftEdge, y1: midY, x2: snappedRect.x, y2: midY, distance: gap },
          {
            axis: 'x',
            x1: snappedRect.x + snappedRect.w,
            y1: midY,
            x2: rightEdge,
            y2: midY,
            distance: gap,
          },
        );
      }
    }
  } else if (nearestLeft && snappedXPos !== null) {
    const gap = Math.round(snappedRect.x - (nearestLeft.x + nearestLeft.w));
    if (gap >= 4 && gap <= 260) {
      const midY = snappedRect.y + snappedRect.h / 2;
      distances.push({
        axis: 'x',
        x1: nearestLeft.x + nearestLeft.w,
        y1: midY,
        x2: snappedRect.x,
        y2: midY,
        distance: gap,
      });
    }
  } else if (nearestRight && snappedXPos !== null) {
    const gap = Math.round(nearestRight.x - (snappedRect.x + snappedRect.w));
    if (gap >= 4 && gap <= 260) {
      const midY = snappedRect.y + snappedRect.h / 2;
      distances.push({
        axis: 'x',
        x1: snappedRect.x + snappedRect.w,
        y1: midY,
        x2: nearestRight.x,
        y2: midY,
        distance: gap,
      });
    }
  }

  // Equal-spacing snap on Y when between/adjacent to vertical neighbors
  const horizOverlapping = others.filter(
    (o) => o.x < snappedRect.x + snappedRect.w && o.x + o.w > snappedRect.x,
  );
  const topNeighbors = horizOverlapping
    .filter((o) => o.y + o.h <= snappedRect.y + 1)
    .sort((a, b) => b.y + b.h - (a.y + a.h));
  const bottomNeighbors = horizOverlapping
    .filter((o) => o.y >= snappedRect.y + snappedRect.h - 1)
    .sort((a, b) => a.y - b.y);

  const nearestTop = topNeighbors[0];
  const nearestBottom = bottomNeighbors[0];

  if (nearestTop && nearestBottom && snappedYPos === null) {
    const topEdge = nearestTop.y + nearestTop.h;
    const bottomEdge = nearestBottom.y;
    const avail = bottomEdge - topEdge - moving.h;
    if (avail >= 4) {
      const idealY = topEdge + avail / 2;
      const diff = idealY - moving.y;
      if (Math.abs(diff) <= threshold) {
        bestDy = diff;
        snappedRect.y = idealY;
        const gap = Math.round(avail / 2);
        const midX = snappedRect.x + snappedRect.w / 2;
        distances.push(
          { axis: 'y', x1: midX, y1: topEdge, x2: midX, y2: snappedRect.y, distance: gap },
          {
            axis: 'y',
            x1: midX,
            y1: snappedRect.y + snappedRect.h,
            x2: midX,
            y2: bottomEdge,
            distance: gap,
          },
        );
      }
    }
  } else if (nearestTop && snappedYPos !== null) {
    const gap = Math.round(snappedRect.y - (nearestTop.y + nearestTop.h));
    if (gap >= 4 && gap <= 260) {
      const midX = snappedRect.x + snappedRect.w / 2;
      distances.push({
        axis: 'y',
        x1: midX,
        y1: nearestTop.y + nearestTop.h,
        x2: midX,
        y2: snappedRect.y,
        distance: gap,
      });
    }
  } else if (nearestBottom && snappedYPos !== null) {
    const gap = Math.round(nearestBottom.y - (snappedRect.y + snappedRect.h));
    if (gap >= 4 && gap <= 260) {
      const midX = snappedRect.x + snappedRect.w / 2;
      distances.push({
        axis: 'y',
        x1: midX,
        y1: snappedRect.y + snappedRect.h,
        x2: midX,
        y2: nearestBottom.y,
        distance: gap,
      });
    }
  }

  if (snappedXPos !== null) {
    guides.push({
      axis: 'x',
      position: snappedXPos,
      start: Math.max(0, snappedXSpan[0]),
      end: Math.min(STAGE_HEIGHT, snappedXSpan[1]),
      kind: snappedXKind,
    });
  }
  if (snappedYPos !== null) {
    guides.push({
      axis: 'y',
      position: snappedYPos,
      start: Math.max(0, snappedYSpan[0]),
      end: Math.min(STAGE_WIDTH, snappedYSpan[1]),
      kind: snappedYKind,
    });
  }

  return {
    dx: Math.round(bestDx),
    dy: Math.round(bestDy),
    guides,
    distances,
  };
}

export function computeResizeRect(
  start: Rect,
  handle: ResizeHandleDir,
  dx: number,
  dy: number,
  keepAspect: boolean,
  rotationDeg = 0,
): Rect {
  // Project pointer delta into element's local rotated frame for intuitive rotated resizing
  const rad = (-rotationDeg * Math.PI) / 180;
  const localDx = rotationDeg ? dx * Math.cos(rad) - dy * Math.sin(rad) : dx;
  const localDy = rotationDeg ? dx * Math.sin(rad) + dy * Math.cos(rad) : dy;

  let { x, y, w, h } = start;
  const aspect = start.w > 0 && start.h > 0 ? start.w / start.h : 1;

  const hasW = handle.includes('w');
  const hasE = handle.includes('e');
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');

  if (hasE) {
    w = Math.max(MIN_EL_W, start.w + localDx);
  }
  if (hasW) {
    const nextW = Math.max(MIN_EL_W, start.w - localDx);
    x = start.x + (start.w - nextW);
    w = nextW;
  }
  if (hasS) {
    h = Math.max(MIN_EL_H, start.h + localDy);
  }
  if (hasN) {
    const nextH = Math.max(MIN_EL_H, start.h - localDy);
    y = start.y + (start.h - nextH);
    h = nextH;
  }

  if (keepAspect) {
    const isCorner = (hasN || hasS) && (hasW || hasE);
    if (isCorner) {
      const scaleW = w / Math.max(1, start.w);
      const scaleH = h / Math.max(1, start.h);
      if (Math.abs(scaleW - 1) >= Math.abs(scaleH - 1)) {
        const nextH = Math.max(MIN_EL_H, w / aspect);
        if (hasN) y = start.y + (start.h - nextH);
        h = nextH;
      } else {
        const nextW = Math.max(MIN_EL_W, h * aspect);
        if (hasW) x = start.x + (start.w - nextW);
        w = nextW;
      }
    } else if (hasE || hasW) {
      const nextH = Math.max(MIN_EL_H, w / aspect);
      y = start.y + (start.h - nextH) / 2;
      h = nextH;
    } else if (hasN || hasS) {
      const nextW = Math.max(MIN_EL_W, h * aspect);
      x = start.x + (start.w - nextW) / 2;
      w = nextW;
    }
  }

  return {
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(w),
    h: Math.round(h),
  };
}

export function computeRotationAngle(
  centerX: number,
  centerY: number,
  pointerX: number,
  pointerY: number,
  shiftSnap: boolean,
): number {
  // 0 deg points straight up (handle is at top center)
  const rad = Math.atan2(pointerY - centerY, pointerX - centerX);
  let deg = (rad * 180) / Math.PI + 90;
  deg = ((deg % 360) + 360) % 360;
  if (shiftSnap) {
    deg = Math.round(deg / 15) * 15;
  } else {
    deg = Math.round(deg);
  }
  return deg % 360;
}

export function alignElements(
  elements: SlideElement[],
  selectedIds: Set<string>,
  op: AlignOp,
): SlideElement[] {
  const selected = elements.filter((el) => selectedIds.has(el.id));
  if (selected.length === 0) return elements;

  const updates = new Map<string, Partial<SlideElement>>();

  if (selected.length === 1) {
    // Align single element relative to the 960x540 stage
    const el = selected[0];
    switch (op) {
      case 'left':
        updates.set(el.id, { x: 48 });
        break;
      case 'center-h':
        updates.set(el.id, { x: Math.round((STAGE_WIDTH - el.w) / 2) });
        break;
      case 'right':
        updates.set(el.id, { x: Math.round(STAGE_WIDTH - 48 - el.w) });
        break;
      case 'top':
        updates.set(el.id, { y: 36 });
        break;
      case 'middle-v':
        updates.set(el.id, { y: Math.round((STAGE_HEIGHT - el.h) / 2) });
        break;
      case 'bottom':
        updates.set(el.id, { y: Math.round(STAGE_HEIGHT - 36 - el.h) });
        break;
      default:
        return elements;
    }
  } else {
    const bounds = getSelectionBounds(elements, selectedIds);
    if (!bounds) return elements;

    switch (op) {
      case 'left':
        for (const el of selected) updates.set(el.id, { x: Math.round(bounds.x) });
        break;
      case 'center-h': {
        const cx = bounds.x + bounds.w / 2;
        for (const el of selected) updates.set(el.id, { x: Math.round(cx - el.w / 2) });
        break;
      }
      case 'right': {
        const right = bounds.x + bounds.w;
        for (const el of selected) updates.set(el.id, { x: Math.round(right - el.w) });
        break;
      }
      case 'top':
        for (const el of selected) updates.set(el.id, { y: Math.round(bounds.y) });
        break;
      case 'middle-v': {
        const cy = bounds.y + bounds.h / 2;
        for (const el of selected) updates.set(el.id, { y: Math.round(cy - el.h / 2) });
        break;
      }
      case 'bottom': {
        const bottom = bounds.y + bounds.h;
        for (const el of selected) updates.set(el.id, { y: Math.round(bottom - el.h) });
        break;
      }
      case 'distribute-h': {
        if (selected.length < 3) return elements;
        const sorted = [...selected].sort((a, b) => a.x - b.x);
        const totalElW = sorted.reduce((acc, el) => acc + el.w, 0);
        const first = sorted[0];
        const last = sorted[sorted.length - 1];
        const span = last.x + last.w - first.x;
        const gap = (span - totalElW) / (sorted.length - 1);
        let cursor = first.x;
        for (const el of sorted) {
          updates.set(el.id, { x: Math.round(cursor) });
          cursor += el.w + gap;
        }
        break;
      }
      case 'distribute-v': {
        if (selected.length < 3) return elements;
        const sorted = [...selected].sort((a, b) => a.y - b.y);
        const totalElH = sorted.reduce((acc, el) => acc + el.h, 0);
        const first = sorted[0];
        const last = sorted[sorted.length - 1];
        const span = last.y + last.h - first.y;
        const gap = (span - totalElH) / (sorted.length - 1);
        let cursor = first.y;
        for (const el of sorted) {
          updates.set(el.id, { y: Math.round(cursor) });
          cursor += el.h + gap;
        }
        break;
      }
    }
  }

  return elements.map((el) => {
    const patch = updates.get(el.id);
    return patch ? { ...el, ...patch } : el;
  });
}
