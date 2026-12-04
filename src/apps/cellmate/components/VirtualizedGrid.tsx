import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Filter, Plus } from 'lucide-react';
import type { CellValidation, SheetChart, SpreadsheetSheet } from '@/core/models';
import {
  colIndexToLetter,
  formatA1,
  formatFormulaValue,
  type FormulaEngine,
  type FormulaRefHighlight,
} from '@/engines/formulas';
import type {
  CellCoords,
  ColumnFilterMap,
  FillDirection,
  InternalClipboard,
  NormalizedRange,
} from '../types';
import {
  adaptFillColorForTheme,
  adaptTextColorForTheme,
  COL_HEADER_HEIGHT,
  computeTextOverflowWidth,
  DEFAULT_COL_WIDTH,
  DEFAULT_ROW_HEIGHT,
  evaluateConditionalStyle,
  extractChartData,
  FORMULA_REF_COLORS,
  getValidationChipTone,
  isCellInRange,
  MAX_COL_WIDTH,
  MAX_ROW_HEIGHT,
  MIN_COL_WIDTH,
  MIN_ROW_HEIGHT,
  prepareConditionalRules,
  ROW_HEADER_WIDTH,
} from '../utils';
import { FloatingChartCard } from './FloatingChartCard';
import { SparklineSvg } from './SparklineSvg';

export interface VirtualizedGridProps {
  sheet: SpreadsheetSheet;
  engine: FormulaEngine;
  engineVersion: number;
  visibleRows: number[];
  selection: NormalizedRange;
  activeCell: CellCoords;
  editingCell: CellCoords | null;
  editDraft: string;
  formulaHighlights: FormulaRefHighlight[];
  clipboard: InternalClipboard | null;
  isDark: boolean;
  filtersEnabled: boolean;
  columnFilters: ColumnFilterMap;
  formatPainterActive: boolean;
  inlineInputRef: React.RefObject<HTMLInputElement | null>;
  gridScrollRef: React.RefObject<HTMLDivElement | null>;
  onCellMouseDown: (row: number, col: number, e: React.MouseEvent) => void;
  onCellMouseEnter: (row: number, col: number) => void;
  onCellDoubleClick: (row: number, col: number) => void;
  onRowHeaderClick: (row: number, e: React.MouseEvent) => void;
  onColHeaderClick: (col: number, e: React.MouseEvent) => void;
  onCornerSelectAll: () => void;
  onContextMenu: (e: React.MouseEvent, row: number, col: number, target: 'cell' | 'rowHeader' | 'colHeader') => void;
  onEditDraftChange: (next: string, caretPos: number) => void;
  onCommitEdit: (moveDir?: 'down' | 'up' | 'right' | 'left' | 'none') => void;
  onCancelEdit: () => void;
  onFillCommit: (target: NormalizedRange, direction: FillDirection, altOrCtrl: boolean) => void;
  onResizeCol: (col: number, width: number) => void;
  onAutoFitCol: (col: number) => void;
  onResizeRow: (row: number, height: number) => void;
  onResetRowHeight: (row: number) => void;
  onToggleCheckbox: (row: number, col: number, nextVal: boolean) => void;
  onSelectDropdownOption: (row: number, col: number, value: string) => void;
  onOpenColFilter: (col: number, x: number, y: number) => void;
  onAddMoreRows: (count: number) => void;
  onAddMoreCols: (count: number) => void;
  // Floating chart actions
  onUpdateChartGeometry: (chartId: string, rect: { x: number; y: number; w: number; h: number }) => void;
  onDockChart: (chartId: string) => void;
  onSendChartToSlideways: (chart: SheetChart) => void;
  onEmbedChartInTypo: (chart: SheetChart) => void;
  onDeleteChart: (chartId: string) => void;
}

const ROW_OVERSCAN = 8;
const COL_OVERSCAN = 4;

function binarySearchOffset(offsets: readonly number[], target: number): number {
  let lo = 0;
  let hi = offsets.length - 2;
  if (hi < 0) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= target) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function VirtualizedGrid({
  sheet,
  engine,
  engineVersion,
  visibleRows,
  selection,
  activeCell,
  editingCell,
  editDraft,
  formulaHighlights,
  clipboard,
  isDark,
  filtersEnabled,
  columnFilters,
  formatPainterActive,
  inlineInputRef,
  gridScrollRef,
  onCellMouseDown,
  onCellMouseEnter,
  onCellDoubleClick,
  onRowHeaderClick,
  onColHeaderClick,
  onCornerSelectAll,
  onContextMenu,
  onEditDraftChange,
  onCommitEdit,
  onCancelEdit,
  onFillCommit,
  onResizeCol,
  onAutoFitCol,
  onResizeRow,
  onResetRowHeight,
  onToggleCheckbox,
  onSelectDropdownOption,
  onOpenColFilter,
  onAddMoreRows,
  onAddMoreCols,
  onUpdateChartGeometry,
  onDockChart,
  onSendChartToSlideways,
  onEmbedChartInTypo,
  onDeleteChart,
}: VirtualizedGridProps) {
  const [scrollPos, setScrollPos] = useState({ top: 0, left: 0 });
  const [viewport, setViewport] = useState({ w: 1200, h: 720 });
  const [fillPreview, setFillPreview] = useState<{
    range: NormalizedRange;
    dir: FillDirection;
  } | null>(null);
  const [openDropdownCell, setOpenDropdownCell] = useState<{
    row: number;
    col: number;
    x: number;
    y: number;
  } | null>(null);
  const [liveColResize, setLiveColResize] = useState<{ col: number; width: number } | null>(null);
  const [liveRowResize, setLiveRowResize] = useState<{ row: number; height: number } | null>(null);

  const rafScrollRef = useRef<number | null>(null);

  // Measure viewport via ResizeObserver
  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el) return;
    const update = () => {
      setViewport({ w: el.clientWidth || 1200, h: el.clientHeight || 720 });
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [gridScrollRef]);

  // Close open cell validation dropdown on outside mousedown
  useEffect(() => {
    if (!openDropdownCell) return;
    const onDown = () => setOpenDropdownCell(null);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [openDropdownCell]);

  const handleScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    if (rafScrollRef.current !== null) return;
    rafScrollRef.current = requestAnimationFrame(() => {
      rafScrollRef.current = null;
      setScrollPos({ top: target.scrollTop, left: target.scrollLeft });
    });
  }, []);

  // Build cumulative column & row offsets (with live drag preview)
  const colWidths = useMemo(() => {
    const arr = new Array<number>(sheet.cols);
    for (let c = 0; c < sheet.cols; c++) {
      if (liveColResize && liveColResize.col === c) {
        arr[c] = liveColResize.width;
      } else {
        arr[c] = sheet.colWidths[c] ?? DEFAULT_COL_WIDTH;
      }
    }
    return arr;
  }, [sheet.cols, sheet.colWidths, liveColResize]);

  const colOffsets = useMemo(() => {
    const off = new Array<number>(sheet.cols + 1);
    off[0] = 0;
    for (let c = 0; c < sheet.cols; c++) {
      off[c + 1] = off[c] + colWidths[c];
    }
    return off;
  }, [colWidths, sheet.cols]);

  const rowHeights = useMemo(() => {
    const arr = new Array<number>(visibleRows.length);
    for (let i = 0; i < visibleRows.length; i++) {
      const r = visibleRows[i];
      if (liveRowResize && liveRowResize.row === r) {
        arr[i] = liveRowResize.height;
      } else {
        arr[i] = sheet.rowHeights[r] ?? DEFAULT_ROW_HEIGHT;
      }
    }
    return arr;
  }, [visibleRows, sheet.rowHeights, liveRowResize]);

  const rowOffsets = useMemo(() => {
    const off = new Array<number>(visibleRows.length + 1);
    off[0] = 0;
    for (let i = 0; i < visibleRows.length; i++) {
      off[i + 1] = off[i] + rowHeights[i];
    }
    return off;
  }, [rowHeights, visibleRows.length]);

  const rowToVisIndex = useMemo(() => {
    const map = new Map<number, number>();
    for (let i = 0; i < visibleRows.length; i++) {
      map.set(visibleRows[i], i);
    }
    return map;
  }, [visibleRows]);

  const freezeRowCount = Math.min(sheet.freezeRows ?? 0, visibleRows.length);
  const freezeColCount = Math.min(sheet.freezeCols ?? 0, sheet.cols);
  const frozenRowsHeight = rowOffsets[freezeRowCount] ?? 0;
  const frozenColsWidth = colOffsets[freezeColCount] ?? 0;

  const totalColsWidth = colOffsets[sheet.cols] ?? 0;
  const totalRowsHeight = rowOffsets[visibleRows.length] ?? 0;
  const canvasW = ROW_HEADER_WIDTH + totalColsWidth;
  const canvasH = COL_HEADER_HEIGHT + totalRowsHeight;

  // Compute virtualized visible windows for scrolling region
  const vRowStart = useMemo(() => {
    const raw = binarySearchOffset(rowOffsets, scrollPos.top + frozenRowsHeight);
    return Math.max(freezeRowCount, raw - ROW_OVERSCAN);
  }, [rowOffsets, scrollPos.top, frozenRowsHeight, freezeRowCount]);

  const vRowEnd = useMemo(() => {
    const raw = binarySearchOffset(rowOffsets, scrollPos.top + viewport.h);
    return Math.min(visibleRows.length - 1, raw + ROW_OVERSCAN);
  }, [rowOffsets, scrollPos.top, viewport.h, visibleRows.length]);

  const vColStart = useMemo(() => {
    const raw = binarySearchOffset(colOffsets, scrollPos.left + frozenColsWidth);
    return Math.max(freezeColCount, raw - COL_OVERSCAN);
  }, [colOffsets, scrollPos.left, frozenColsWidth, freezeColCount]);

  const vColEnd = useMemo(() => {
    const raw = binarySearchOffset(colOffsets, scrollPos.left + viewport.w);
    return Math.min(sheet.cols - 1, raw + COL_OVERSCAN);
  }, [colOffsets, scrollPos.left, viewport.w, sheet.cols]);

  // Prepare conditional formatting rules once per engineVersion / sheet change
  const preparedRules = useMemo(
    () => prepareConditionalRules(sheet, engine),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheet, engine, engineVersion],
  );

  // Compute merged-cell skip map
  const mergeSkipSet = useMemo(() => {
    const skip = new Set<string>();
    for (const [ref, cell] of Object.entries(sheet.cells)) {
      const span = cell.style?.mergeSpan;
      if (!span || (span[0] <= 1 && span[1] <= 1)) continue;
      // Find row/col from ref
      const m = /^([A-Z]+)(\d+)$/.exec(ref);
      if (!m) continue;
      let col = 0;
      for (let i = 0; i < m[1].length; i++) col = col * 26 + (m[1].charCodeAt(i) - 64);
      col -= 1;
      const row = Number(m[2]) - 1;
      for (let dr = 0; dr < span[0]; dr++) {
        for (let dc = 0; dc < span[1]; dc++) {
          if (dr === 0 && dc === 0) continue;
          skip.add(`${row + dr}:${col + dc}`);
        }
      }
    }
    return skip;
  }, [sheet.cells]);

  // Helper: convert (clientX, clientY) -> (row, col) for Fill Handle drag
  const coordsFromPointer = useCallback(
    (clientX: number, clientY: number): CellCoords => {
      const el = gridScrollRef.current;
      if (!el) return activeCell;
      const rect = el.getBoundingClientRect();
      const xInContent = clientX - rect.left + el.scrollLeft - ROW_HEADER_WIDTH;
      const yInContent = clientY - rect.top + el.scrollTop - COL_HEADER_HEIGHT;
      const col = Math.max(0, Math.min(sheet.cols - 1, binarySearchOffset(colOffsets, Math.max(0, xInContent))));
      const visIdx = Math.max(
        0,
        Math.min(visibleRows.length - 1, binarySearchOffset(rowOffsets, Math.max(0, yInContent))),
      );
      return { row: visibleRows[visIdx] ?? 0, col };
    },
    [gridScrollRef, activeCell, sheet.cols, colOffsets, visibleRows, rowOffsets],
  );

  // Fill Handle 4-Direction Dragging
  const startFillDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const src = selection;
    let latestPreview: { range: NormalizedRange; dir: FillDirection } | null = null;
    let lastMod = e.altKey || e.ctrlKey;

    const onMove = (ev: PointerEvent) => {
      lastMod = ev.altKey || ev.ctrlKey;
      const pt = coordsFromPointer(ev.clientX, ev.clientY);
      const dDown = pt.row - src.r2;
      const dUp = src.r1 - pt.row;
      const dRight = pt.col - src.c2;
      const dLeft = src.c1 - pt.col;
      const maxDelta = Math.max(dDown, dUp, dRight, dLeft);

      if (maxDelta <= 0) {
        latestPreview = null;
        setFillPreview(null);
        return;
      }

      if (dDown === maxDelta) {
        latestPreview = {
          dir: 'down',
          range: { r1: src.r1, c1: src.c1, r2: pt.row, c2: src.c2 },
        };
      } else if (dUp === maxDelta) {
        latestPreview = {
          dir: 'up',
          range: { r1: pt.row, c1: src.c1, r2: src.r2, c2: src.c2 },
        };
      } else if (dRight === maxDelta) {
        latestPreview = {
          dir: 'right',
          range: { r1: src.r1, c1: src.c1, r2: src.r2, c2: pt.col },
        };
      } else {
        latestPreview = {
          dir: 'left',
          range: { r1: src.r1, c1: pt.col, r2: src.r2, c2: src.c2 },
        };
      }
      setFillPreview(latestPreview);
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const mod = ev.altKey || ev.ctrlKey || lastMod;
      const finalPrev = latestPreview;
      setFillPreview(null);
      if (finalPrev) {
        onFillCommit(finalPrev.range, finalPrev.dir, mod);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Column Resize Dragging
  const startColResize = (col: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const baseW = colWidths[col];
    let finalW = baseW;

    const onMove = (ev: PointerEvent) => {
      finalW = Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, Math.round(baseW + ev.clientX - startX)));
      setLiveColResize({ col, width: finalW });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setLiveColResize(null);
      if (finalW !== baseW) onResizeCol(col, finalW);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Row Resize Dragging
  const startRowResize = (row: number, visIdx: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const baseH = rowHeights[visIdx];
    let finalH = baseH;

    const onMove = (ev: PointerEvent) => {
      finalH = Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, Math.round(baseH + ev.clientY - startY)));
      setLiveRowResize({ row, height: finalH });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setLiveRowResize(null);
      if (finalH !== baseH) onResizeRow(row, finalH);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Helper to resolve validation for a specific cell
  const getValidationForCell = useCallback(
    (ref: string): CellValidation | undefined => {
      return sheet.validations?.[ref];
    },
    [sheet.validations],
  );

  // Render a single spreadsheet cell at absolute (left, top, width, height)
  const renderCell = (visIdx: number, col: number) => {
    const row = visibleRows[visIdx];
    if (mergeSkipSet.has(`${row}:${col}`)) return null;

    const ref = formatA1(row, col);
    const cellData = sheet.cells[ref];
    const style = cellData?.style;
    const formulaVal = engine.getValue(sheet.name, ref);
    const cond = evaluateConditionalStyle(row, col, sheet.name, engine, preparedRules, isDark);
    const validation = getValidationForCell(ref);

    // Compute cell dimensions (including mergeSpan if merged)
    let width = colWidths[col];
    let height = rowHeights[visIdx];
    if (style?.mergeSpan) {
      const [rs, cs] = style.mergeSpan;
      if (cs > 1) {
        const endC = Math.min(sheet.cols, col + cs);
        width = colOffsets[endC] - colOffsets[col];
      }
      if (rs > 1) {
        const endVis = Math.min(visibleRows.length, visIdx + rs);
        height = rowOffsets[endVis] - rowOffsets[visIdx];
      }
    }

    const left = ROW_HEADER_WIDTH + colOffsets[col];
    const top = COL_HEADER_HEIGHT + rowOffsets[visIdx];

    const isSelected = isCellInRange(row, col, selection);
    const isActive = row === activeCell.row && col === activeCell.col;
    const isEditing = editingCell !== null && editingCell.row === row && editingCell.col === col;

    const displayText =
      formulaVal.type === 'sparkline' ? '' : formatFormulaValue(formulaVal, style);

    const align =
      style?.align ??
      (formulaVal.type === 'number' || formulaVal.type === 'boolean' ? 'right' : 'left');

    const bgColor = cond?.bgColor ?? adaptFillColorForTheme(style?.bgColor, isDark);
    const textColor =
      formulaVal.type === 'error'
        ? 'var(--danger)'
        : cond?.textColor ?? adaptTextColorForTheme(style?.textColor, isDark);

    const isDropdownOpen =
      openDropdownCell !== null && openDropdownCell.row === row && openDropdownCell.col === col;

    const canOverflowRight =
      !isEditing &&
      !style?.wrapText &&
      !style?.mergeSpan &&
      align === 'left' &&
      displayText.length > 0 &&
      formulaVal.type !== 'number' &&
      formulaVal.type !== 'boolean' &&
      formulaVal.type !== 'sparkline' &&
      validation?.kind !== 'checkbox' &&
      !(validation?.kind === 'list' && validation.options && validation.options.length > 0);

    const overflowMaxWidth = canOverflowRight
      ? computeTextOverflowWidth(
          sheet,
          engine,
          row,
          col,
          colWidths,
          freezeColCount,
          mergeSkipSet,
        )
      : null;

    const cellInlineStyle: React.CSSProperties = {
      left,
      top,
      width,
      height,
      backgroundColor: bgColor,
      color: textColor,
      fontWeight: style?.bold ? 600 : undefined,
      fontStyle: style?.italic ? 'italic' : undefined,
      textDecoration:
        style?.underline && style?.strikethrough
          ? 'underline line-through'
          : style?.underline
            ? 'underline'
            : style?.strikethrough
              ? 'line-through'
              : undefined,
      fontSize: style?.fontSize ? `${style.fontSize}px` : undefined,
      justifyContent:
        align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start',
      textAlign: align,
    };

    const classNames = [
      'cm-cell',
      isSelected && !isActive ? 'cm-cell-in-sel' : '',
      isActive ? 'cm-cell-active' : '',
      style?.wrapText ? 'cm-cell-wrap' : '',
      style?.borderAll ? 'cm-cell-border-all' : '',
      style?.borderBottom ? 'cm-cell-border-bottom' : '',
      formulaVal.type === 'number' ? 'br-tabular' : '',
      formulaVal.type === 'error' ? 'cm-cell-error br-mono' : '',
      style?.mergeSpan ? 'cm-cell-merged' : '',
      overflowMaxWidth !== null ? 'cm-cell-overflow' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <div
        key={`${row}:${col}`}
        className={classNames}
        style={cellInlineStyle}
        data-row={row}
        data-col={col}
        data-ref={ref}
        title={cellData?.note ? `${ref} Note: ${cellData.note}` : undefined}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          if ((e.target as HTMLElement).closest('.cm-cell-dropdown-trigger, .cm-cell-dropdown-menu, .cm-cell-checkbox')) {
            return;
          }
          onCellMouseDown(row, col, e);
        }}
        onMouseEnter={() => onCellMouseEnter(row, col)}
        onDoubleClick={() => onCellDoubleClick(row, col)}
        onContextMenu={(e) => onContextMenu(e, row, col, 'cell')}
      >
        {/* Conditional Data Bar background */}
        {cond?.dataBarPercent !== undefined && (
          <span
            className="cm-data-bar"
            style={{
              width: `${cond.dataBarPercent}%`,
              background: cond.dataBarColor ?? 'var(--app-cellmate)',
            }}
          />
        )}

        {/* Cell Note indicator corner triangle */}
        {cellData?.note && <span className="cm-note-triangle" aria-hidden="true" />}

        {/* Cell Content */}
        {isEditing ? (
          <input
            ref={inlineInputRef}
            type="text"
            className={`cm-inline-input ${editDraft.trim().startsWith('=') ? 'br-mono' : ''}`}
            value={editDraft}
            autoFocus
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) =>
              onEditDraftChange(editDraft, e.currentTarget.selectionStart ?? editDraft.length)
            }
            onKeyUp={(e) =>
              onEditDraftChange(editDraft, e.currentTarget.selectionStart ?? editDraft.length)
            }
            onChange={(e) =>
              onEditDraftChange(e.target.value, e.target.selectionStart ?? e.target.value.length)
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                onCommitEdit(e.shiftKey ? 'up' : 'down');
              } else if (e.key === 'Tab') {
                e.preventDefault();
                e.stopPropagation();
                onCommitEdit(e.shiftKey ? 'left' : 'right');
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onCancelEdit();
              }
            }}
          />
        ) : validation?.kind === 'checkbox' ? (
          <button
            type="button"
            className="cm-cell-checkbox"
            data-checked={formulaVal.type === 'boolean' ? formulaVal.value : displayText.toUpperCase() === 'TRUE'}
            onClick={(e) => {
              e.stopPropagation();
              const cur =
                formulaVal.type === 'boolean'
                  ? formulaVal.value
                  : displayText.toUpperCase() === 'TRUE';
              onToggleCheckbox(row, col, !cur);
            }}
            aria-label={`Toggle checkbox at ${ref}`}
          >
            {(formulaVal.type === 'boolean' ? formulaVal.value : displayText.toUpperCase() === 'TRUE') && (
              <Check size={11} strokeWidth={3} />
            )}
          </button>
        ) : formulaVal.type === 'sparkline' ? (
          <SparklineSvg meta={formulaVal.meta} />
        ) : validation?.kind === 'list' && validation.options && validation.options.length > 0 ? (
          <div className="cm-cell-chip-wrap">
            <span
              className={displayText ? 'cm-val-chip' : 'cm-val-chip-empty'}
              data-tone={displayText ? getValidationChipTone(displayText) : undefined}
            >
              {displayText || 'Select…'}
            </span>
            <button
              type="button"
              className="cm-cell-dropdown-trigger"
              aria-label={`Choose value for ${ref}`}
              onMouseDown={(e) => {
                e.stopPropagation();
                if (isDropdownOpen) {
                  setOpenDropdownCell(null);
                } else {
                  const cellEl = e.currentTarget.closest('.cm-cell');
                  const rect = (cellEl ?? e.currentTarget).getBoundingClientRect();
                  setOpenDropdownCell({
                    row,
                    col,
                    x: Math.min(rect.left, Math.max(8, window.innerWidth - 170)),
                    y: Math.min(rect.bottom + 2, Math.max(8, window.innerHeight - 210)),
                  });
                }
              }}
            >
              <ChevronDown size={11} />
            </button>
            {isDropdownOpen && openDropdownCell && (
              <div
                className="cm-cell-dropdown-menu"
                style={{ left: openDropdownCell.x, top: openDropdownCell.y }}
                onMouseDown={(e) => e.stopPropagation()}
              >
                {validation.options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      onSelectDropdownOption(row, col, opt);
                      setOpenDropdownCell(null);
                    }}
                  >
                    <span>{opt}</span>
                    {opt === displayText && <Check size={12} />}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <span
            className={`cm-cell-text${overflowMaxWidth !== null ? ' cm-cell-text-overflow' : ''}`}
            style={overflowMaxWidth !== null ? { maxWidth: overflowMaxWidth } : undefined}
          >
            {displayText}
          </span>
        )}
      </div>
    );
  };

  // Compute selection perimeter rectangle (if visible)
  const selRect = useMemo(() => {
    const startVis = rowToVisIndex.get(selection.r1);
    const endVis = rowToVisIndex.get(selection.r2);
    // Find nearest visible bounds if some rows inside selection are filtered out
    let minV = startVis ?? -1;
    let maxV = endVis ?? -1;
    if (minV === -1 || maxV === -1) {
      for (let i = 0; i < visibleRows.length; i++) {
        const r = visibleRows[i];
        if (r >= selection.r1 && r <= selection.r2) {
          if (minV === -1) minV = i;
          maxV = i;
        }
      }
    }
    if (minV === -1 || maxV === -1) return null;
    return {
      left: ROW_HEADER_WIDTH + colOffsets[selection.c1],
      top: COL_HEADER_HEIGHT + rowOffsets[minV],
      width: colOffsets[selection.c2 + 1] - colOffsets[selection.c1],
      height: rowOffsets[maxV + 1] - rowOffsets[minV],
    };
  }, [selection, rowToVisIndex, visibleRows, colOffsets, rowOffsets]);

  // Compute fill preview rectangle
  const fillRect = useMemo(() => {
    if (!fillPreview) return null;
    const r = fillPreview.range;
    const minV = rowToVisIndex.get(r.r1);
    const maxV = rowToVisIndex.get(r.r2);
    if (minV === undefined || maxV === undefined) return null;
    return {
      left: ROW_HEADER_WIDTH + colOffsets[r.c1],
      top: COL_HEADER_HEIGHT + rowOffsets[minV],
      width: colOffsets[r.c2 + 1] - colOffsets[r.c1],
      height: rowOffsets[maxV + 1] - rowOffsets[minV],
    };
  }, [fillPreview, rowToVisIndex, colOffsets, rowOffsets]);

  // Compute copied range marching-ants rectangle
  const copyRect = useMemo(() => {
    if (!clipboard || clipboard.sheetName !== sheet.name) return null;
    const minV = rowToVisIndex.get(clipboard.originRow);
    const maxV = rowToVisIndex.get(clipboard.originRow + clipboard.rowCount - 1);
    if (minV === undefined || maxV === undefined) return null;
    const endCol = Math.min(sheet.cols - 1, clipboard.originCol + clipboard.colCount - 1);
    return {
      left: ROW_HEADER_WIDTH + colOffsets[clipboard.originCol],
      top: COL_HEADER_HEIGHT + rowOffsets[minV],
      width: colOffsets[endCol + 1] - colOffsets[clipboard.originCol],
      height: rowOffsets[maxV + 1] - rowOffsets[minV],
    };
  }, [clipboard, sheet.name, sheet.cols, rowToVisIndex, colOffsets, rowOffsets]);

  // Formula reference highlight boxes (for current sheet)
  const highlightRects = useMemo(() => {
    if (formulaHighlights.length === 0) return [];
    const rects: { left: number; top: number; width: number; height: number; color: string; key: string }[] = [];
    for (let i = 0; i < formulaHighlights.length; i++) {
      const h = formulaHighlights[i];
      if (h.sheet && h.sheet !== sheet.name) continue;
      const minV = rowToVisIndex.get(h.range.start.row);
      const maxV = rowToVisIndex.get(h.range.end.row);
      if (minV === undefined || maxV === undefined) continue;
      const c1 = Math.max(0, Math.min(sheet.cols - 1, h.range.start.col));
      const c2 = Math.max(0, Math.min(sheet.cols - 1, h.range.end.col));
      rects.push({
        key: `${i}-${h.raw}`,
        left: ROW_HEADER_WIDTH + colOffsets[c1],
        top: COL_HEADER_HEIGHT + rowOffsets[minV],
        width: colOffsets[c2 + 1] - colOffsets[c1],
        height: rowOffsets[maxV + 1] - rowOffsets[minV],
        color: FORMULA_REF_COLORS[h.colorIndex % FORMULA_REF_COLORS.length],
      });
    }
    return rects;
  }, [formulaHighlights, sheet.name, sheet.cols, rowToVisIndex, colOffsets, rowOffsets]);

  // Helper to render column header cell
  const renderColHeader = (c: number) => {
    const active = c >= selection.c1 && c <= selection.c2;
    const hasFilter = Boolean(columnFilters[c]);
    return (
      <div
        key={`ch-${c}`}
        className="cm-col-header"
        data-active={active}
        style={{
          left: ROW_HEADER_WIDTH + colOffsets[c],
          top: 0,
          width: colWidths[c],
          height: COL_HEADER_HEIGHT,
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          if ((e.target as HTMLElement).closest('.cm-col-resize, .cm-col-filter-btn')) return;
          onColHeaderClick(c, e);
        }}
        onContextMenu={(e) => onContextMenu(e, 0, c, 'colHeader')}
      >
        <span className="cm-col-letter">{colIndexToLetter(c)}</span>
        {filtersEnabled && (
          <button
            type="button"
            className="cm-col-filter-btn"
            data-filtered={hasFilter}
            title={`Filter column ${colIndexToLetter(c)}`}
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              onOpenColFilter(c, rect.left, rect.bottom + 4);
            }}
          >
            <Filter size={10} />
          </button>
        )}
        <div
          className="cm-col-resize"
          onPointerDown={(e) => startColResize(c, e)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onAutoFitCol(c);
          }}
          title="Drag to resize · Double-click to auto-fit"
        />
      </div>
    );
  };

  // Helper to render row header cell
  const renderRowHeader = (visIdx: number) => {
    const r = visibleRows[visIdx];
    const active = r >= selection.r1 && r <= selection.r2;
    return (
      <div
        key={`rh-${r}`}
        className="cm-row-header br-tabular"
        data-active={active}
        style={{
          left: 0,
          top: COL_HEADER_HEIGHT + rowOffsets[visIdx],
          width: ROW_HEADER_WIDTH,
          height: rowHeights[visIdx],
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          if ((e.target as HTMLElement).closest('.cm-row-resize')) return;
          onRowHeaderClick(r, e);
        }}
        onContextMenu={(e) => onContextMenu(e, r, 0, 'rowHeader')}
      >
        <span>{r + 1}</span>
        <div
          className="cm-row-resize"
          onPointerDown={(e) => startRowResize(r, visIdx, e)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onResetRowHeight(r);
          }}
          title="Drag to resize · Double-click to reset"
        />
      </div>
    );
  };

  // Build visible row/col index arrays for each quadrant
  const scrollVisRows: number[] = [];
  for (let i = vRowStart; i <= vRowEnd; i++) scrollVisRows.push(i);
  const scrollCols: number[] = [];
  for (let c = vColStart; c <= vColEnd; c++) scrollCols.push(c);

  const frozenVisRows: number[] = [];
  for (let i = 0; i < freezeRowCount; i++) frozenVisRows.push(i);
  const frozenCols: number[] = [];
  for (let c = 0; c < freezeColCount; c++) frozenCols.push(c);

  const floatingCharts = useMemo(
    () => (sheet.charts ?? []).filter((ch) => Boolean(ch.floating)),
    [sheet.charts],
  );

  const selLayer = useMemo<'body' | 'top' | 'left' | 'corner'>(() => {
    const startVis = rowToVisIndex.get(selection.r1);
    const endVis = rowToVisIndex.get(selection.r2);
    const inFrozenRows =
      freezeRowCount > 0 &&
      startVis !== undefined &&
      endVis !== undefined &&
      endVis < freezeRowCount;
    const inFrozenCols = freezeColCount > 0 && selection.c2 < freezeColCount;
    if (inFrozenRows && inFrozenCols) return 'corner';
    if (inFrozenRows) return 'top';
    if (inFrozenCols) return 'left';
    return 'body';
  }, [selection, rowToVisIndex, freezeRowCount, freezeColCount]);

  const renderSelectionFrame = () =>
    selRect ? (
      <div
        className="cm-selection-frame"
        style={{
          left: selRect.left,
          top: selRect.top,
          width: selRect.width,
          height: selRect.height,
        }}
      >
        {!editingCell && (
          <div
            className="cm-fill-handle"
            onPointerDown={startFillDrag}
            title="Drag to Smart Fill (hold Alt/Ctrl to increment numbers)"
          />
        )}
      </div>
    ) : null;

  const frozenTopH = COL_HEADER_HEIGHT + frozenRowsHeight;
  const frozenLeftW = ROW_HEADER_WIDTH + frozenColsWidth;

  return (
    <div
      ref={gridScrollRef}
      className={`cm-grid-scroll ${formatPainterActive ? 'cm-painter-cursor' : ''}`}
      onScroll={handleScroll}
    >
      <div
        className="cm-grid-canvas"
        style={{ width: canvasW, height: canvasH + 46 }}
      >
        {/* LAYER 1: Scrolling Body Quadrant */}
        <div className="cm-layer-body" style={{ width: canvasW, height: canvasH }}>
          {scrollVisRows.map((visIdx) =>
            scrollCols.map((col) => renderCell(visIdx, col)),
          )}

          {/* Formula Reference Highlights */}
          {highlightRects.map((hr) => (
            <div
              key={hr.key}
              className="cm-formula-ref-box"
              style={{
                left: hr.left,
                top: hr.top,
                width: hr.width,
                height: hr.height,
                borderColor: hr.color,
                backgroundColor: `${hr.color}16`,
              }}
            />
          ))}

          {/* Copied / Cut Marching-Ants Outline */}
          {copyRect && (
            <div
              className="cm-copy-outline"
              style={{
                left: copyRect.left,
                top: copyRect.top,
                width: copyRect.width,
                height: copyRect.height,
              }}
            />
          )}

          {/* Smart Fill Preview */}
          {fillRect && (
            <div
              className="cm-fill-preview"
              style={{
                left: fillRect.left,
                top: fillRect.top,
                width: fillRect.width,
                height: fillRect.height,
              }}
            />
          )}

          {/* Selection Perimeter Frame & Smart Fill Handle */}
          {selLayer === 'body' && renderSelectionFrame()}

          {/* Floating Resizable On-Canvas Charts */}
          {floatingCharts.map((ch) => (
            <FloatingChartCard
              key={ch.id}
              chart={ch}
              data={extractChartData(ch, sheet, engine)}
              onUpdateGeometry={onUpdateChartGeometry}
              onDock={onDockChart}
              onSendToSlideways={onSendChartToSlideways}
              onEmbedInTypo={onEmbedChartInTypo}
              onDelete={onDeleteChart}
            />
          ))}
        </div>

        {/* LAYER 2: Sticky Left (Row Headers + Frozen Columns) */}
        <div
          className="cm-layer-left"
          data-frozen={freezeColCount > 0}
          style={{ width: frozenLeftW, height: canvasH }}
        >
          {scrollVisRows.map((visIdx) => (
            <React.Fragment key={`lrow-${visibleRows[visIdx]}`}>
              {renderRowHeader(visIdx)}
              {frozenCols.map((col) => renderCell(visIdx, col))}
            </React.Fragment>
          ))}
          {selLayer === 'left' && renderSelectionFrame()}
        </div>

        {/* LAYER 3: Sticky Top (Column Headers + Frozen Rows) */}
        <div
          className="cm-layer-top"
          data-frozen={freezeRowCount > 0}
          style={{ width: canvasW, height: frozenTopH }}
        >
          {scrollCols.map((col) => renderColHeader(col))}
          {frozenVisRows.map((visIdx) =>
            scrollCols.map((col) => renderCell(visIdx, col)),
          )}
          {selLayer === 'top' && renderSelectionFrame()}
        </div>

        {/* LAYER 4: Sticky Top-Left Corner (Select-All + Frozen Col Headers + Frozen Row Headers + Intersection) */}
        <div
          className="cm-layer-corner"
          data-frozen-r={freezeRowCount > 0}
          data-frozen-c={freezeColCount > 0}
          style={{ width: frozenLeftW, height: frozenTopH }}
        >
          <button
            type="button"
            className="cm-corner-btn"
            style={{ width: ROW_HEADER_WIDTH, height: COL_HEADER_HEIGHT }}
            onClick={onCornerSelectAll}
            title="Select all populated cells (press ⌘A twice for full sheet)"
            aria-label="Select all"
          />
          {frozenCols.map((col) => renderColHeader(col))}
          {frozenVisRows.map((visIdx) => (
            <React.Fragment key={`crow-${visibleRows[visIdx]}`}>
              {renderRowHeader(visIdx)}
              {frozenCols.map((col) => renderCell(visIdx, col))}
            </React.Fragment>
          ))}
          {selLayer === 'corner' && renderSelectionFrame()}
        </div>

        {/* Quick Expand Grid Bar at bottom of sheet */}
        <div
          className="cm-expand-bar"
          style={{ top: canvasH + 6, left: ROW_HEADER_WIDTH + 8 }}
        >
          <button
            type="button"
            className="br-btn br-btn-subtle br-btn-xs"
            onClick={() => onAddMoreRows(100)}
          >
            <Plus size={12} /> Add 100 Rows
          </button>
          <button
            type="button"
            className="br-btn br-btn-subtle br-btn-xs"
            onClick={() => onAddMoreCols(10)}
          >
            <Plus size={12} /> Add 10 Columns
          </button>
          <span className="cm-expand-meta br-tabular">
            {sheet.rows.toLocaleString()} rows × {sheet.cols} cols
          </span>
        </div>
      </div>
    </div>
  );
}
