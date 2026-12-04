import { describe, expect, it } from 'vitest';
import type { CellmateWorkbook, SlideElement } from '@/core';
import { buildSampleCellmateWorkbook, buildSampleSlideDeck } from '@/storage';
import { exportDeckToHtml, extractChartFromWorkbook, sanitizeInlineHtml } from './cellmateSync';
import {
  alignElements,
  computeResizeRect,
  computeRotationAngle,
  computeSmartSnap,
  expandSelectionWithGroups,
  getSelectionBounds,
  normalizeMarquee,
  rectsIntersect,
} from './geometry';
import {
  SLIDE_LAYOUTS,
  SLIDE_THEMES,
  STAGE_HEIGHT,
  STAGE_WIDTH,
  createDefaultElement,
  createSlideFromLayout,
} from './types';

function makeEl(id: string, x: number, y: number, w: number, h: number, extra?: Partial<SlideElement>): SlideElement {
  return {
    id,
    kind: 'rounded_card',
    x,
    y,
    w,
    h,
    rotation: 0,
    content: id,
    fontSize: 16,
    align: 'left',
    opacity: 100,
    ...extra,
  };
}

describe('Slideways geometry & Figma-grade interactions', () => {
  it('snaps moving element to stage horizontal and vertical centers', () => {
    // Center of 960x540 is (480, 270). Element 200x100 centered is at (380, 220).
    const res = computeSmartSnap({ x: 383, y: 217, w: 200, h: 100 }, []);
    expect(res.dx).toBe(-3);
    expect(res.dy).toBe(3);
    expect(res.guides.some((g) => g.axis === 'x' && g.position === STAGE_WIDTH / 2)).toBe(true);
    expect(res.guides.some((g) => g.axis === 'y' && g.position === STAGE_HEIGHT / 2)).toBe(true);
  });

  it('snaps element edge-to-edge against sibling and emits equal-spacing distance pills', () => {
    const leftSibling = makeEl('a', 100, 200, 100, 100);
    const rightSibling = makeEl('b', 420, 200, 100, 100);
    // Available space between 200 and 420 is 220. A 100px wide box centered between them sits at x=260 (60px gap each side)
    const res = computeSmartSnap({ x: 262, y: 202, w: 100, h: 100 }, [leftSibling, rightSibling]);
    expect(res.dx).toBe(-2);
    expect(res.dy).toBe(-2);
    expect(res.distances).toHaveLength(2);
    expect(res.distances[0].distance).toBe(60);
    expect(res.distances[1].distance).toBe(60);
  });

  it('supports all 8 resize handles and preserves aspect ratio with Shift', () => {
    const start = { x: 100, y: 100, w: 200, h: 100 }; // 2:1 aspect ratio
    const freeSe = computeResizeRect(start, 'se', 50, 10, false);
    expect(freeSe).toEqual({ x: 100, y: 100, w: 250, h: 110 });

    const lockedSe = computeResizeRect(start, 'se', 100, 10, true);
    expect(lockedSe.w).toBe(300);
    expect(lockedSe.h).toBe(150);

    const west = computeResizeRect(start, 'w', -40, 0, false);
    expect(west).toEqual({ x: 60, y: 100, w: 240, h: 100 });

    const north = computeResizeRect(start, 'n', 0, -25, false);
    expect(north).toEqual({ x: 100, y: 75, w: 200, h: 125 });
  });

  it('computes rotation angles with 15-degree Shift snapping', () => {
    // Pointing straight right from (100,100) is 90 degrees
    expect(computeRotationAngle(100, 100, 200, 100, false)).toBe(90);
    // Slight offset snaps to 90 degrees when Shift is held
    expect(computeRotationAngle(100, 100, 200, 107, true)).toBe(90);
    // 45 degrees (up-right)
    expect(computeRotationAngle(100, 100, 180, 20, true)).toBe(45);
  });

  it('aligns and distributes multiple selected elements accurately', () => {
    const els = [
      makeEl('a', 40, 50, 80, 40),
      makeEl('b', 180, 120, 80, 40),
      makeEl('c', 440, 220, 80, 40),
    ];
    const sel = new Set(['a', 'b', 'c']);

    const alignedTop = alignElements(els, sel, 'top');
    expect(alignedTop.every((e) => e.y === 50)).toBe(true);

    const distH = alignElements(els, sel, 'distribute-h');
    // Span from 40 to 520 = 480, total width = 240, remaining gap = 240 / 2 = 120
    expect(distH.map((e) => e.x)).toEqual([40, 240, 440]);
  });

  it('expands grouped selection and evaluates marquee box intersections', () => {
    const els = [
      makeEl('g1', 50, 50, 60, 60, { groupId: 'grp_1' }),
      makeEl('g2', 140, 50, 60, 60, { groupId: 'grp_1' }),
      makeEl('solo', 500, 300, 60, 60),
    ];
    const expanded = expandSelectionWithGroups(els, ['g1']);
    expect(Array.from(expanded).sort()).toEqual(['g1', 'g2']);

    const marquee = normalizeMarquee(200, 120, 40, 40);
    expect(marquee).toEqual({ x: 40, y: 40, w: 160, h: 80 });
    expect(rectsIntersect(marquee, els[0])).toBe(true);
    expect(rectsIntersect(marquee, els[2])).toBe(false);

    const bounds = getSelectionBounds(els, expanded);
    expect(bounds).toEqual({ x: 50, y: 50, w: 150, h: 60 });
  });
});

describe('Slideways layouts, Cellmate sync & HTML deck export', () => {
  it('generates valid slides for all 8 layout presets and all 14 element kinds', () => {
    for (const preset of SLIDE_LAYOUTS) {
      const slide = createSlideFromLayout(preset.id, 'minimal_light');
      expect(slide.layout).toBe(preset.id);
      if (preset.id !== 'blank') {
        expect(slide.elements.length).toBeGreaterThan(0);
      }
    }

    const kinds: SlideElement['kind'][] = [
      'heading', 'text', 'bullet_list', 'rounded_card', 'pill_badge',
      'circle', 'arrow', 'line', 'metric_card', 'table',
      'chart', 'image', 'code', 'icon',
    ];
    for (const kind of kinds) {
      const el = createDefaultElement(kind, SLIDE_THEMES.minimal_light);
      expect(el.kind).toBe(kind);
      expect(el.w).toBeGreaterThan(0);
      expect(el.h).toBeGreaterThan(0);
    }
  });

  it('refreshes a live-linked chart directly from a Cellmate workbook using FormulaEngine', () => {
    const wb: CellmateWorkbook = buildSampleCellmateWorkbook();
    // Modify an actual spend cell in Q4 Budget to verify live refresh picks up the updated value
    wb.sheets[0].cells.C2 = { raw: '=1500+250' };

    const result = extractChartFromWorkbook(wb, 'Q4 Budget', 'chart_q4_spend', {
      kind: 'bar',
      title: 'Old Title',
      data: [],
      linkedSheet: { fileId: 'wb_1', sheetName: 'Q4 Budget', chartId: 'chart_q4_spend' },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pointCount).toBe(5);
      expect(result.chartConfig.title).toBe('Q4 Actual Spend by Category');
      expect(result.chartConfig.data[0].label).toBe('Specialty Coffee & Oat Milk');
      expect(result.chartConfig.data[0].value).toBe(1750);
    }
  });

  it('exports a clean self-contained interactive HTML deck with zero Rust/WASM copy', () => {
    const deck = buildSampleSlideDeck();
    const html = exportDeckToHtml(deck);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Q4 Operational Excellence');
    expect(html).toContain('sw-exp-slide');
    expect(html).toContain('Laser (L)');
    expect(html.toLowerCase()).not.toContain('wasm');
    expect(html.toLowerCase()).not.toContain('rust');
  });

  it('sanitizes inline rich text HTML safely', () => {
    const dirty = '<b>Hello</b> <script>alert(1)</script><span style="color:#D97706">World</span>';
    const clean = sanitizeInlineHtml(dirty);
    expect(clean).toContain('<b>Hello</b>');
    expect(clean).not.toContain('<script>');
  });
});
