import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpZA,
  BarChart3,
  Bold,
  CheckSquare,
  Combine,
  DollarSign,
  Filter,
  Grid,
  Italic,
  ListChecks,
  PaintBucket,
  PaintRoller,
  Palette,
  Percent,
  Redo2,
  Snowflake,
  Sparkles,
  Strikethrough,
  Terminal,
  Type,
  Underline,
  Undo2,
  WrapText,
} from 'lucide-react';
import type { CellStyle, SpreadsheetSheet } from '@/core/models';
import { Popover } from '@/components';
import type { DrawerMode } from '../types';
import { FILL_COLOR_SWATCHES, TEXT_COLOR_SWATCHES } from '../utils';

export interface CellmateToolbarProps {
  canUndo: boolean;
  canRedo: boolean;
  activeStyle: CellStyle;
  sheet: SpreadsheetSheet;
  formatPainterActive: boolean;
  filtersEnabled: boolean;
  activeFilterCount: number;
  drawer: DrawerMode;
  isRecordingMacro: boolean;
  recordedStepCount: number;
  onUndo: () => void;
  onRedo: () => void;
  onToggleFormatPainter: () => void;
  onApplyStyle: (patch: Partial<CellStyle>) => void;
  onToggleMerge: () => void;
  onSetFreeze: (rows: number, cols: number) => void;
  onFreezeAtActive: () => void;
  onSort: (ascending: boolean) => void;
  onToggleFilters: () => void;
  onOpenValidation: () => void;
  onToggleDrawer: (mode: DrawerMode) => void;
}

const FONT_SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24] as const;

export function CellmateToolbar({
  canUndo,
  canRedo,
  activeStyle,
  sheet,
  formatPainterActive,
  filtersEnabled,
  activeFilterCount,
  drawer,
  isRecordingMacro,
  recordedStepCount,
  onUndo,
  onRedo,
  onToggleFormatPainter,
  onApplyStyle,
  onToggleMerge,
  onSetFreeze,
  onFreezeAtActive,
  onSort,
  onToggleFilters,
  onOpenValidation,
  onToggleDrawer,
}: CellmateToolbarProps) {
  const numFmt = activeStyle.numberFormat ?? 'general';
  const hasFreeze = sheet.freezeRows > 0 || sheet.freezeCols > 0;

  return (
    <div className="br-tool-bar cm-toolbar" role="toolbar" aria-label="Spreadsheet formatting">
      {/* Undo / Redo / Format Painter */}
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        disabled={!canUndo}
        onClick={onUndo}
        title="Undo (⌘Z)"
        aria-label="Undo"
      >
        <Undo2 size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        disabled={!canRedo}
        onClick={onRedo}
        title="Redo (⌘⇧Z)"
        aria-label="Redo"
      >
        <Redo2 size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={formatPainterActive}
        onClick={onToggleFormatPainter}
        title="Format Painter (copy active cell style to next clicked range)"
        aria-label="Format Painter"
      >
        <PaintRoller size={14} />
      </button>

      <div className="br-tool-sep" />

      {/* Number Formats */}
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={numFmt === 'currency'}
        onClick={() => onApplyStyle({ numberFormat: numFmt === 'currency' ? 'general' : 'currency' })}
        title="Format as Currency ($)"
        aria-label="Currency format"
      >
        <DollarSign size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={numFmt === 'percent'}
        onClick={() => onApplyStyle({ numberFormat: numFmt === 'percent' ? 'general' : 'percent' })}
        title="Format as Percent (%)"
        aria-label="Percent format"
      >
        <Percent size={14} />
      </button>
      <button
        type="button"
        className="cm-tb-text-btn br-mono"
        data-active={numFmt === 'decimal2'}
        onClick={() => onApplyStyle({ numberFormat: numFmt === 'decimal2' ? 'general' : 'decimal2' })}
        title="Format as 2 Decimals (.00)"
      >
        .00
      </button>
      <button
        type="button"
        className="cm-tb-text-btn br-mono"
        data-active={numFmt === 'integer'}
        onClick={() => onApplyStyle({ numberFormat: numFmt === 'integer' ? 'general' : 'integer' })}
        title="Format as Integer"
      >
        Int
      </button>
      <select
        className="cm-tb-select"
        aria-label="Number format"
        value={numFmt}
        onChange={(e) =>
          onApplyStyle({ numberFormat: e.target.value as CellStyle['numberFormat'] })
        }
      >
        <option value="general">General</option>
        <option value="currency">Currency ($)</option>
        <option value="percent">Percent (%)</option>
        <option value="decimal2">Decimal (.00)</option>
        <option value="integer">Integer</option>
        <option value="date">Date</option>
      </select>

      <div className="br-tool-sep" />

      {/* Font Size & Typography */}
      <select
        className="cm-tb-select cm-tb-size-select br-tabular"
        aria-label="Font size"
        value={activeStyle.fontSize ?? 13}
        onChange={(e) => onApplyStyle({ fontSize: Number(e.target.value) })}
      >
        {FONT_SIZES.map((sz) => (
          <option key={sz} value={sz}>
            {sz}
          </option>
        ))}
      </select>

      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={Boolean(activeStyle.bold)}
        onClick={() => onApplyStyle({ bold: !activeStyle.bold })}
        title="Bold (⌘B)"
        aria-label="Bold"
      >
        <Bold size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={Boolean(activeStyle.italic)}
        onClick={() => onApplyStyle({ italic: !activeStyle.italic })}
        title="Italic (⌘I)"
        aria-label="Italic"
      >
        <Italic size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={Boolean(activeStyle.underline)}
        onClick={() => onApplyStyle({ underline: !activeStyle.underline })}
        title="Underline (⌘U)"
        aria-label="Underline"
      >
        <Underline size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={Boolean(activeStyle.strikethrough)}
        onClick={() => onApplyStyle({ strikethrough: !activeStyle.strikethrough })}
        title="Strikethrough"
        aria-label="Strikethrough"
      >
        <Strikethrough size={14} />
      </button>

      {/* Text Color Popover */}
      <Popover
        align="left"
        width={216}
        trigger={
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm cm-color-trigger"
            title="Text color"
            aria-label="Text color"
          >
            <Type size={13} />
            <span
              className="cm-color-bar"
              style={{ background: activeStyle.textColor || 'var(--text-primary)' }}
            />
          </button>
        }
      >
        {(close) => (
          <div className="cm-swatch-popover">
            <div className="br-menu-label">Text Color</div>
            <div className="cm-swatch-grid">
              {TEXT_COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.label}
                  type="button"
                  className="cm-swatch-cell"
                  data-active={(activeStyle.textColor ?? '') === sw.value}
                  title={sw.label}
                  style={{ background: sw.color }}
                  onClick={() => {
                    onApplyStyle({ textColor: sw.value || undefined });
                    close();
                  }}
                >
                  {sw.value === '' && <span className="cm-swatch-auto">A</span>}
                </button>
              ))}
            </div>
          </div>
        )}
      </Popover>

      {/* Fill Color Popover */}
      <Popover
        align="left"
        width={216}
        trigger={
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm cm-color-trigger"
            title="Fill color"
            aria-label="Fill color"
          >
            <PaintBucket size={13} />
            <span
              className="cm-color-bar"
              style={{ background: activeStyle.bgColor || 'var(--border-strong)' }}
            />
          </button>
        }
      >
        {(close) => (
          <div className="cm-swatch-popover">
            <div className="br-menu-label">Cell Fill</div>
            <div className="cm-swatch-grid">
              {FILL_COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.label}
                  type="button"
                  className="cm-swatch-cell"
                  data-active={(activeStyle.bgColor ?? '') === sw.value}
                  data-none={sw.value === ''}
                  title={sw.label}
                  style={{ background: sw.value || undefined }}
                  onClick={() => {
                    onApplyStyle({ bgColor: sw.value || undefined });
                    close();
                  }}
                />
              ))}
            </div>
          </div>
        )}
      </Popover>

      {/* Borders Popover */}
      <Popover
        align="left"
        width={176}
        trigger={
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            data-active={Boolean(activeStyle.borderAll || activeStyle.borderBottom)}
            title="Cell borders"
            aria-label="Borders"
          >
            <Grid size={14} />
          </button>
        }
      >
        {(close) => (
          <>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                onApplyStyle({ borderAll: true, borderBottom: false });
                close();
              }}
            >
              <span className="br-menu-item-left">All Borders</span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                onApplyStyle({ borderAll: false, borderBottom: true });
                close();
              }}
            >
              <span className="br-menu-item-left">Bottom Border</span>
            </button>
            <div className="br-menu-sep" />
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                onApplyStyle({ borderAll: false, borderBottom: false });
                close();
              }}
            >
              <span className="br-menu-item-left">Clear Borders</span>
            </button>
          </>
        )}
      </Popover>

      <div className="br-tool-sep" />

      {/* Alignment, Wrap, Merge */}
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={activeStyle.align === 'left'}
        onClick={() => onApplyStyle({ align: 'left' })}
        title="Align Left"
        aria-label="Align Left"
      >
        <AlignLeft size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={activeStyle.align === 'center'}
        onClick={() => onApplyStyle({ align: 'center' })}
        title="Align Center"
        aria-label="Align Center"
      >
        <AlignCenter size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={activeStyle.align === 'right'}
        onClick={() => onApplyStyle({ align: 'right' })}
        title="Align Right"
        aria-label="Align Right"
      >
        <AlignRight size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={Boolean(activeStyle.wrapText)}
        onClick={() => onApplyStyle({ wrapText: !activeStyle.wrapText })}
        title="Wrap Text"
        aria-label="Wrap Text"
      >
        <WrapText size={14} />
      </button>
      <button
        type="button"
        className="br-icon-btn br-icon-btn-sm"
        data-active={Boolean(activeStyle.mergeSpan)}
        onClick={onToggleMerge}
        title="Merge / Unmerge selected cells"
        aria-label="Merge cells"
      >
        <Combine size={14} />
      </button>

      <div className="br-tool-sep" />

      {/* Freeze Panes Popover */}
      <Popover
        align="left"
        width={210}
        trigger={
          <button
            type="button"
            className="br-btn br-btn-ghost br-btn-xs"
            data-active={hasFreeze}
            title="Freeze Rows & Columns"
          >
            <Snowflake size={13} />
            <span>
              {hasFreeze
                ? `Freeze ${sheet.freezeRows > 0 ? `${sheet.freezeRows}R` : ''}${sheet.freezeRows > 0 && sheet.freezeCols > 0 ? '/' : ''}${sheet.freezeCols > 0 ? `${sheet.freezeCols}C` : ''}`
                : 'Freeze'}
            </span>
          </button>
        }
      >
        {(close) => (
          <>
            <div className="br-menu-label">Freeze Panes</div>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                onSetFreeze(sheet.freezeRows === 1 ? 0 : 1, sheet.freezeCols);
                close();
              }}
            >
              <span>{sheet.freezeRows === 1 ? '✓ Freeze Row 1' : 'Freeze Row 1'}</span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                onSetFreeze(sheet.freezeRows, sheet.freezeCols === 1 ? 0 : 1);
                close();
              }}
            >
              <span>{sheet.freezeCols === 1 ? '✓ Freeze Column A' : 'Freeze Column A'}</span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                onFreezeAtActive();
                close();
              }}
            >
              <span>Freeze up to Active Cell</span>
            </button>
            {hasFreeze && (
              <>
                <div className="br-menu-sep" />
                <button
                  type="button"
                  className="br-menu-item"
                  onClick={() => {
                    onSetFreeze(0, 0);
                    close();
                  }}
                >
                  <span>Unfreeze All</span>
                </button>
              </>
            )}
          </>
        )}
      </Popover>

      {/* Sort & Filter */}
      <Popover
        align="left"
        width={190}
        trigger={
          <button
            type="button"
            className="br-btn br-btn-ghost br-btn-xs"
            data-active={filtersEnabled || activeFilterCount > 0}
            title="Sort & Column Filters"
          >
            <Filter size={13} />
            <span>Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
          </button>
        }
      >
        {(close) => (
          <>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                onSort(true);
                close();
              }}
            >
              <span className="br-menu-item-left">
                <ArrowDownAZ size={14} /> Sort A → Z
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                onSort(false);
                close();
              }}
            >
              <span className="br-menu-item-left">
                <ArrowUpZA size={14} /> Sort Z → A
              </span>
            </button>
            <div className="br-menu-sep" />
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                onToggleFilters();
                close();
              }}
            >
              <span className="br-menu-item-left">
                <ListChecks size={14} /> {filtersEnabled ? 'Hide Column Filters' : 'Enable Column Filters'}
              </span>
            </button>
          </>
        )}
      </Popover>

      {/* Data Validation */}
      <button
        type="button"
        className="br-btn br-btn-ghost br-btn-xs"
        onClick={onOpenValidation}
        title="Data Validation (Dropdown Chips, Checkboxes, Number Range)"
      >
        <CheckSquare size={13} />
        <span>Validate</span>
      </button>

      {/* Conditional Formatting Drawer */}
      <button
        type="button"
        className="br-btn br-btn-ghost br-btn-xs"
        data-active={drawer === 'conditional'}
        onClick={() => onToggleDrawer('conditional')}
        title="Conditional Formatting (Rules, Color Scale, Data Bars)"
      >
        <Palette size={13} />
        <span>
          Format Rules
          {(sheet.conditionalRules?.length ?? 0) > 0 ? ` (${sheet.conditionalRules.length})` : ''}
        </span>
      </button>

      <div className="cm-toolbar-spacer" />

      {/* Charts & Macros Studio Drawers */}
      <button
        type="button"
        className="br-btn br-btn-ghost br-btn-xs"
        data-active={drawer === 'charts'}
        onClick={() => onToggleDrawer('charts')}
        title="Charts Studio"
      >
        <BarChart3 size={13} />
        <span>
          Charts{(sheet.charts?.length ?? 0) > 0 ? ` (${sheet.charts.length})` : ''}
        </span>
      </button>

      <button
        type="button"
        className="br-btn br-btn-ghost br-btn-xs"
        data-active={drawer === 'macros' || isRecordingMacro}
        onClick={() => onToggleDrawer('macros')}
        title="JS Macros & Recorder"
      >
        {isRecordingMacro ? (
          <span className="cm-rec-dot" aria-hidden="true" />
        ) : (
          <Terminal size={13} />
        )}
        <span>{isRecordingMacro ? `Rec (${recordedStepCount})` : 'Macros'}</span>
        {!isRecordingMacro && <Sparkles size={11} style={{ opacity: 0.6 }} />}
      </button>
    </div>
  );
}
