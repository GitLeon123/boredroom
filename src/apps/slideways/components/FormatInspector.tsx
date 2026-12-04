import { useRef, useState } from 'react';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Bold,
  Copy,
  FolderOpen,
  Group,
  Italic,
  Layers,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Ungroup,
  Unlink,
  Upload,
} from 'lucide-react';
import {
  type Slide,
  type SlideDeck,
  type SlideElement,
  type SlideThemeId,
  type SlideTransition,
} from '@/core';
import { SegmentedControl } from '@/components';
import { stripHtmlToPlain } from '../cellmateSync';
import {
  ACCENT_SWATCHES,
  CHART_PALETTE,
  FILL_SWATCHES,
  SLIDE_GRADIENTS,
  SLIDE_ICON_KEYS,
  SLIDE_LAYOUTS,
  SLIDE_THEMES,
  SLIDE_THEME_ORDER,
  SLIDE_TRANSITIONS,
  TEXT_SWATCHES,
  getElementKindLabel,
  type AlignOp,
} from '../types';
import { SlideIconGlyph } from './SlideIconGlyph';

export type InspectorTab = 'format' | 'slide' | 'layers';

export interface FormatInspectorProps {
  deck: SlideDeck;
  slide: Slide;
  selectedIds: Set<string>;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onSelectIds: (ids: Set<string>) => void;
  onUpdateElements: (patches: Record<string, Partial<SlideElement>>, pushHistory?: boolean) => void;
  onAlignSelected: (op: AlignOp) => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onReorderZ: (op: 'front' | 'back' | 'forward' | 'backward') => void;
  onMoveLayerIndex: (fromElIdx: number, toElIdx: number) => void;
  onThemeChange: (theme: SlideThemeId) => void;
  onTransitionChange: (transition: SlideTransition) => void;
  onApplySlideLayout: (layout: Slide['layout']) => void;
  onUpdateSlide: (patch: Partial<Slide>) => void;
  onUploadImageForElement: (elementId: string, file: File) => void;
  onOpenHoardImagePicker: (elementId: string) => void;
  onOpenHoardBgPicker: () => void;
  onRefreshLinkedChart: (elementId: string) => void;
  refreshingChartId: string | null;
}

const CODE_LANGUAGES = [
  'typescript',
  'javascript',
  'python',
  'sql',
  'html',
  'css',
  'json',
  'bash',
];

export function FormatInspector({
  deck,
  slide,
  selectedIds,
  activeTab,
  onTabChange,
  onSelectIds,
  onUpdateElements,
  onAlignSelected,
  onGroupSelected,
  onUngroupSelected,
  onDuplicateSelected,
  onDeleteSelected,
  onReorderZ,
  onMoveLayerIndex,
  onThemeChange,
  onTransitionChange,
  onApplySlideLayout,
  onUpdateSlide,
  onUploadImageForElement,
  onOpenHoardImagePicker,
  onOpenHoardBgPicker,
  onRefreshLinkedChart,
  refreshingChartId,
}: FormatInspectorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragLayerIdx, setDragLayerIdx] = useState<number | null>(null);

  const selectedElements = slide.elements.filter((e) => selectedIds.has(e.id));
  const single = selectedElements.length === 1 ? selectedElements[0] : null;
  const hasGroup = selectedElements.some((e) => Boolean(e.groupId));
  const palette = SLIDE_THEMES[deck.theme] ?? SLIDE_THEMES.minimal_light;

  const patchSelected = (patch: Partial<SlideElement>, pushHistory = true) => {
    const map: Record<string, Partial<SlideElement>> = {};
    for (const el of selectedElements) {
      map[el.id] = patch;
    }
    onUpdateElements(map, pushHistory);
  };

  const patchSingle = (patch: Partial<SlideElement>, pushHistory = true) => {
    if (!single) return;
    onUpdateElements({ [single.id]: patch }, pushHistory);
  };

  return (
    <aside className="sw-inspector" aria-label="Format Inspector">
      <div className="sw-inspector-tabs">
        <SegmentedControl<InspectorTab>
          value={activeTab}
          onChange={onTabChange}
          ariaLabel="Inspector section"
          options={[
            { value: 'format', label: 'Format', icon: <Sliders size={12} /> },
            { value: 'slide', label: 'Slide', icon: <Palette size={12} /> },
            { value: 'layers', label: 'Layers', icon: <Layers size={12} />, badge: slide.elements.length },
          ]}
        />
      </div>

      <div className="sw-inspector-body">
        {/* ======================== TAB 1: FORMAT ======================== */}
        {activeTab === 'format' && (
          <>
            {selectedElements.length === 0 ? (
              <div className="sw-insp-empty">
                <Sparkles size={20} style={{ color: 'var(--app-slideways)' }} />
                <div className="sw-insp-empty-title">No Element Selected</div>
                <div className="sw-insp-empty-sub">
                  Click any element on the stage to customize typography, fill, borders, charts, or click-to-reveal build order.
                </div>
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-sm"
                  onClick={() => onTabChange('slide')}
                >
                  <Palette size={13} /> Edit Slide & Theme
                </button>
              </div>
            ) : (
              <>
                {/* Element Header + Quick Actions */}
                <div className="sw-insp-section">
                  <div className="sw-insp-row-between">
                    <span className="sw-insp-kind-pill">
                      {single
                        ? getElementKindLabel(single.kind)
                        : `${selectedElements.length} Elements`}
                    </span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {selectedElements.length >= 2 && (
                        <button
                          type="button"
                          className="br-icon-btn br-icon-btn-sm"
                          title="Group (⌘G)"
                          onClick={onGroupSelected}
                        >
                          <Group size={13} />
                        </button>
                      )}
                      {hasGroup && (
                        <button
                          type="button"
                          className="br-icon-btn br-icon-btn-sm"
                          title="Ungroup (⌘⇧G)"
                          onClick={onUngroupSelected}
                        >
                          <Ungroup size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="br-icon-btn br-icon-btn-sm"
                        title="Duplicate (⌘D)"
                        onClick={onDuplicateSelected}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        className="br-icon-btn br-icon-btn-sm"
                        style={{ color: 'var(--danger)' }}
                        title="Delete (Del)"
                        onClick={onDeleteSelected}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Align & Distribute */}
                <div className="sw-insp-section">
                  <div className="sw-insp-label">
                    {selectedElements.length > 1 ? 'Align & Distribute' : 'Align to Stage'}
                  </div>
                  <div className="sw-align-grid">
                    <button type="button" className="sw-align-btn" title="Align Left" onClick={() => onAlignSelected('left')}>
                      <AlignStartVertical size={13} />
                    </button>
                    <button type="button" className="sw-align-btn" title="Align Center Horizontally" onClick={() => onAlignSelected('center-h')}>
                      <AlignCenterVertical size={13} />
                    </button>
                    <button type="button" className="sw-align-btn" title="Align Right" onClick={() => onAlignSelected('right')}>
                      <AlignEndVertical size={13} />
                    </button>
                    <button type="button" className="sw-align-btn" title="Align Top" onClick={() => onAlignSelected('top')}>
                      <AlignStartHorizontal size={13} />
                    </button>
                    <button type="button" className="sw-align-btn" title="Align Middle Vertically" onClick={() => onAlignSelected('middle-v')}>
                      <AlignCenterHorizontal size={13} />
                    </button>
                    <button type="button" className="sw-align-btn" title="Align Bottom" onClick={() => onAlignSelected('bottom')}>
                      <AlignEndHorizontal size={13} />
                    </button>
                    <button
                      type="button"
                      className="sw-align-btn"
                      title="Distribute Horizontally (3+ elements)"
                      disabled={selectedElements.length < 3}
                      onClick={() => onAlignSelected('distribute-h')}
                    >
                      <AlignHorizontalSpaceAround size={13} />
                    </button>
                    <button
                      type="button"
                      className="sw-align-btn"
                      title="Distribute Vertically (3+ elements)"
                      disabled={selectedElements.length < 3}
                      onClick={() => onAlignSelected('distribute-v')}
                    >
                      <AlignVerticalSpaceAround size={13} />
                    </button>
                  </div>
                </div>

                {/* Single-Element Position, Size & Rotation */}
                {single && (
                  <div className="sw-insp-section">
                    <div className="sw-insp-label">Transform (960×540)</div>
                    <div className="sw-geom-grid">
                      <label className="sw-num-field">
                        <span>X</span>
                        <input
                          type="number"
                          value={Math.round(single.x)}
                          onChange={(e) => patchSingle({ x: Number(e.target.value) || 0 })}
                        />
                      </label>
                      <label className="sw-num-field">
                        <span>Y</span>
                        <input
                          type="number"
                          value={Math.round(single.y)}
                          onChange={(e) => patchSingle({ y: Number(e.target.value) || 0 })}
                        />
                      </label>
                      <label className="sw-num-field">
                        <span>W</span>
                        <input
                          type="number"
                          min={24}
                          value={Math.round(single.w)}
                          onChange={(e) => patchSingle({ w: Math.max(24, Number(e.target.value) || 24) })}
                        />
                      </label>
                      <label className="sw-num-field">
                        <span>H</span>
                        <input
                          type="number"
                          min={18}
                          value={Math.round(single.h)}
                          onChange={(e) => patchSingle({ h: Math.max(18, Number(e.target.value) || 18) })}
                        />
                      </label>
                    </div>
                    <div className="sw-rot-row">
                      <label className="sw-num-field" style={{ flex: 1 }}>
                        <span>Rot°</span>
                        <input
                          type="number"
                          value={Math.round(single.rotation ?? 0)}
                          onChange={(e) =>
                            patchSingle({ rotation: ((Number(e.target.value) || 0) % 360 + 360) % 360 })
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        title="Reset rotation to 0°"
                        onClick={() => patchSingle({ rotation: 0 })}
                      >
                        <RotateCcw size={11} /> 0°
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        title="Rotate +90°"
                        onClick={() => patchSingle({ rotation: ((single.rotation ?? 0) + 90) % 360 })}
                      >
                        +90°
                      </button>
                    </div>
                  </div>
                )}

                {/* ELEMENT-SPECIFIC STUDIO CONTROLS */}
                {single?.kind === 'chart' && single.chartConfig && (
                  <div className="sw-insp-section">
                    <div className="sw-insp-label">Chart Data & Style</div>

                    {/* Live Cellmate Link Card */}
                    {single.chartConfig.linkedSheet && (
                      <div className="sw-cellmate-sync-card">
                        <div className="sw-cellmate-sync-head">
                          <span className="sw-cellmate-dot" />
                          <span>Live Cellmate: {single.chartConfig.linkedSheet.sheetName}</span>
                        </div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                          <button
                            type="button"
                            className="br-btn br-btn-primary br-btn-xs"
                            style={{ flex: 1 }}
                            disabled={refreshingChartId === single.id}
                            onClick={() => onRefreshLinkedChart(single.id)}
                          >
                            <RefreshCw
                              size={11}
                              className={refreshingChartId === single.id ? 'sw-spin' : undefined}
                            />
                            Refresh from Cellmate
                          </button>
                          <button
                            type="button"
                            className="br-btn br-btn-ghost br-btn-xs"
                            title="Unlink from Cellmate"
                            onClick={() => {
                              const { linkedSheet: _removed, ...rest } = single.chartConfig!;
                              patchSingle({ chartConfig: rest });
                            }}
                          >
                            <Unlink size={11} />
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="sw-chart-kind-row">
                      {(['bar', 'line', 'area', 'pie', 'donut'] as const).map((k) => (
                        <button
                          key={k}
                          type="button"
                          className="sw-chip-btn"
                          data-active={single.chartConfig?.kind === k}
                          onClick={() =>
                            patchSingle({ chartConfig: { ...single.chartConfig!, kind: k } })
                          }
                        >
                          {k[0].toUpperCase() + k.slice(1)}
                        </button>
                      ))}
                    </div>

                    <input
                      type="text"
                      className="br-input br-input-sm"
                      value={single.chartConfig.title}
                      placeholder="Chart title…"
                      onChange={(e) =>
                        patchSingle(
                          { chartConfig: { ...single.chartConfig!, title: e.target.value } },
                          false,
                        )
                      }
                    />

                    <div className="sw-chart-rows">
                      {single.chartConfig.data.map((pt, idx) => (
                        <div key={idx} className="sw-chart-data-row">
                          <input
                            type="color"
                            className="sw-mini-color"
                            value={pt.color || CHART_PALETTE[idx % CHART_PALETTE.length]}
                            onChange={(e) => {
                              const nextData = single.chartConfig!.data.map((d, i) =>
                                i === idx ? { ...d, color: e.target.value } : d,
                              );
                              patchSingle({
                                chartConfig: { ...single.chartConfig!, data: nextData },
                              });
                            }}
                          />
                          <input
                            type="text"
                            className="br-input br-input-sm"
                            value={pt.label}
                            placeholder="Label"
                            onChange={(e) => {
                              const nextData = single.chartConfig!.data.map((d, i) =>
                                i === idx ? { ...d, label: e.target.value } : d,
                              );
                              patchSingle(
                                { chartConfig: { ...single.chartConfig!, data: nextData } },
                                false,
                              );
                            }}
                          />
                          <input
                            type="number"
                            className="br-input br-input-sm sw-chart-val-in br-tabular"
                            value={pt.value}
                            onChange={(e) => {
                              const nextData = single.chartConfig!.data.map((d, i) =>
                                i === idx ? { ...d, value: Number(e.target.value) || 0 } : d,
                              );
                              patchSingle(
                                { chartConfig: { ...single.chartConfig!, data: nextData } },
                                false,
                              );
                            }}
                          />
                          <button
                            type="button"
                            className="br-icon-btn br-icon-btn-sm"
                            disabled={single.chartConfig!.data.length <= 1}
                            onClick={() => {
                              const nextData = single.chartConfig!.data.filter((_, i) => i !== idx);
                              patchSingle({
                                chartConfig: { ...single.chartConfig!, data: nextData },
                              });
                            }}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      className="br-btn br-btn-subtle br-btn-xs"
                      onClick={() => {
                        const len = single.chartConfig!.data.length;
                        const nextData = [
                          ...single.chartConfig!.data,
                          {
                            label: `Item ${len + 1}`,
                            value: 50,
                            color: CHART_PALETTE[len % CHART_PALETTE.length],
                          },
                        ];
                        patchSingle({ chartConfig: { ...single.chartConfig!, data: nextData } });
                      }}
                    >
                      <Plus size={12} /> Add Data Point
                    </button>
                  </div>
                )}

                {single?.kind === 'table' && (
                  <div className="sw-insp-section">
                    <div className="sw-insp-label">Table Structure</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      <button
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        onClick={() => {
                          const rows = single.tableRows ?? [['A', 'B']];
                          const cols = rows[0]?.length ?? 2;
                          patchSingle({ tableRows: [...rows, Array.from({ length: cols }, () => '')] });
                        }}
                      >
                        <Plus size={11} /> Add Row
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        disabled={(single.tableRows?.length ?? 0) <= 1}
                        onClick={() => {
                          const rows = single.tableRows ?? [];
                          patchSingle({ tableRows: rows.slice(0, -1) });
                        }}
                      >
                        <Trash2 size={11} /> Del Row
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        onClick={() => {
                          const rows = single.tableRows ?? [['A', 'B']];
                          patchSingle({
                            tableRows: rows.map((r, i) => [...r, i === 0 ? `Col ${r.length + 1}` : '']),
                          });
                        }}
                      >
                        <Plus size={11} /> Add Col
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        disabled={(single.tableRows?.[0]?.length ?? 0) <= 1}
                        onClick={() => {
                          const rows = single.tableRows ?? [];
                          patchSingle({ tableRows: rows.map((r) => r.slice(0, -1)) });
                        }}
                      >
                        <Trash2 size={11} /> Del Col
                      </button>
                    </div>
                  </div>
                )}

                {single?.kind === 'image' && (
                  <div className="sw-insp-section">
                    <div className="sw-insp-label">Image Source</div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) onUploadImageForElement(single.id, file);
                        e.target.value = '';
                      }}
                    />
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        style={{ flex: 1 }}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload size={12} /> Upload
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        style={{ flex: 1 }}
                        onClick={() => onOpenHoardImagePicker(single.id)}
                      >
                        <FolderOpen size={12} /> Hoard…
                      </button>
                    </div>
                    <input
                      type="url"
                      className="br-input br-input-sm"
                      placeholder="Paste image URL…"
                      value={single.imageUrl ?? ''}
                      onChange={(e) =>
                        patchSingle({ imageUrl: e.target.value, imageBlobId: undefined }, false)
                      }
                    />
                    <input
                      type="text"
                      className="br-input br-input-sm"
                      placeholder="Alt text / caption"
                      value={single.content}
                      onChange={(e) => patchSingle({ content: e.target.value }, false)}
                    />
                  </div>
                )}

                {single?.kind === 'code' && (
                  <div className="sw-insp-section">
                    <div className="sw-insp-label">Code Snippet</div>
                    <select
                      className="br-select"
                      value={single.codeLang || 'typescript'}
                      onChange={(e) => patchSingle({ codeLang: e.target.value })}
                    >
                      {CODE_LANGUAGES.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                    <textarea
                      className="br-textarea br-mono"
                      style={{ fontSize: 12, minHeight: 96 }}
                      value={single.content}
                      onChange={(e) => patchSingle({ content: e.target.value }, false)}
                    />
                  </div>
                )}

                {single?.kind === 'icon' && (
                  <div className="sw-insp-section">
                    <div className="sw-insp-label">Vector Icon</div>
                    <div className="sw-icon-picker-grid">
                      {SLIDE_ICON_KEYS.map((key) => (
                        <button
                          key={key}
                          type="button"
                          className="sw-icon-pick-cell"
                          data-active={(single.iconName || 'Sparkles') === key}
                          title={key}
                          onClick={() => patchSingle({ iconName: key })}
                        >
                          <SlideIconGlyph name={key} size={16} />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Text Content & Typography */}
                {single &&
                  !['chart', 'image', 'arrow', 'line', 'icon', 'code', 'table'].includes(single.kind) && (
                    <div className="sw-insp-section">
                      <div className="sw-insp-label">Content</div>
                      <textarea
                        className="br-textarea"
                        style={{ minHeight: 68, fontSize: 12.5 }}
                        value={stripHtmlToPlain(single.content)}
                        placeholder={single.placeholder || 'Element text…'}
                        onChange={(e) => patchSingle({ content: e.target.value }, false)}
                      />
                    </div>
                  )}

                {single && !['image', 'arrow', 'line', 'icon'].includes(single.kind) && (
                  <div className="sw-insp-section">
                    <div className="sw-insp-row-between">
                      <span className="sw-insp-label">Typography</span>
                      <span className="sw-insp-val br-tabular">{single.fontSize} pt</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={112}
                      value={single.fontSize}
                      className="sw-range"
                      onChange={(e) => patchSingle({ fontSize: Number(e.target.value) })}
                    />
                    <div className="sw-typo-row">
                      <button
                        type="button"
                        className="sw-chip-btn"
                        data-active={Boolean(single.bold)}
                        onClick={() => patchSingle({ bold: !single.bold })}
                        title="Bold"
                      >
                        <Bold size={13} />
                      </button>
                      <button
                        type="button"
                        className="sw-chip-btn"
                        data-active={Boolean(single.italic)}
                        onClick={() => patchSingle({ italic: !single.italic })}
                        title="Italic"
                      >
                        <Italic size={13} />
                      </button>
                      <span className="br-tool-sep" />
                      <button
                        type="button"
                        className="sw-chip-btn"
                        data-active={single.align === 'left'}
                        onClick={() => patchSingle({ align: 'left' })}
                        title="Align Left"
                      >
                        <AlignLeft size={13} />
                      </button>
                      <button
                        type="button"
                        className="sw-chip-btn"
                        data-active={single.align === 'center'}
                        onClick={() => patchSingle({ align: 'center' })}
                        title="Align Center"
                      >
                        <AlignCenter size={13} />
                      </button>
                      <button
                        type="button"
                        className="sw-chip-btn"
                        data-active={single.align === 'right'}
                        onClick={() => patchSingle({ align: 'right' })}
                        title="Align Right"
                      >
                        <AlignRight size={13} />
                      </button>
                    </div>
                  </div>
                )}

                {/* Appearance: Fill, Text Color, Stroke, Radius, Shadow, Opacity */}
                <div className="sw-insp-section">
                  <div className="sw-insp-row-between">
                    <span className="sw-insp-label">Fill Color</span>
                    <button
                      type="button"
                      className="sw-link-reset"
                      onClick={() => patchSelected({ fillColor: undefined })}
                    >
                      None
                    </button>
                  </div>
                  <div className="sw-swatch-row">
                    {FILL_SWATCHES.map((sw) => (
                      <button
                        key={sw.value}
                        type="button"
                        className="sw-mini-swatch"
                        data-active={single?.fillColor === sw.value}
                        style={{ background: sw.value }}
                        title={sw.label}
                        onClick={() => patchSelected({ fillColor: sw.value })}
                      />
                    ))}
                    <input
                      type="color"
                      className="sw-mini-color"
                      title="Custom fill color"
                      value={single?.fillColor || palette.surface}
                      onChange={(e) => patchSelected({ fillColor: e.target.value })}
                    />
                  </div>
                </div>

                <div className="sw-insp-section">
                  <div className="sw-insp-row-between">
                    <span className="sw-insp-label">Text / Icon Color</span>
                    <button
                      type="button"
                      className="sw-link-reset"
                      onClick={() => patchSelected({ textColor: undefined })}
                    >
                      Auto
                    </button>
                  </div>
                  <div className="sw-swatch-row">
                    {TEXT_SWATCHES.map((sw) => (
                      <button
                        key={sw.value}
                        type="button"
                        className="sw-mini-swatch"
                        data-active={single?.textColor === sw.value}
                        style={{ background: sw.value }}
                        title={sw.label}
                        onClick={() => patchSelected({ textColor: sw.value })}
                      />
                    ))}
                    <input
                      type="color"
                      className="sw-mini-color"
                      title="Custom text color"
                      value={single?.textColor || palette.ink}
                      onChange={(e) => patchSelected({ textColor: e.target.value })}
                    />
                  </div>
                </div>

                <div className="sw-insp-section">
                  <div className="sw-insp-row-between">
                    <span className="sw-insp-label">Stroke & Border</span>
                    <span className="sw-insp-val br-tabular">{single?.strokeWidth ?? 0} px</span>
                  </div>
                  <div className="sw-stroke-row">
                    <input
                      type="color"
                      className="sw-mini-color"
                      value={single?.strokeColor || palette.accent}
                      onChange={(e) =>
                        patchSelected({
                          strokeColor: e.target.value,
                          strokeWidth: Math.max(1, single?.strokeWidth ?? 2),
                        })
                      }
                    />
                    <input
                      type="range"
                      min={0}
                      max={12}
                      value={single?.strokeWidth ?? 0}
                      className="sw-range"
                      onChange={(e) => patchSelected({ strokeWidth: Number(e.target.value) })}
                    />
                  </div>

                  <div className="sw-insp-row-between" style={{ marginTop: 8 }}>
                    <span className="sw-insp-label">Corner Radius</span>
                    <span className="sw-insp-val br-tabular">{single?.borderRadius ?? 0} px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={48}
                    value={single?.borderRadius ?? 0}
                    className="sw-range"
                    onChange={(e) => patchSelected({ borderRadius: Number(e.target.value) })}
                  />

                  <div className="sw-insp-label" style={{ marginTop: 8 }}>
                    Shadow
                  </div>
                  <div className="sw-shadow-row">
                    {(['none', 'sm', 'md', 'lg'] as const).map((sh) => (
                      <button
                        key={sh}
                        type="button"
                        className="sw-chip-btn"
                        data-active={(single?.shadow ?? 'none') === sh}
                        onClick={() => patchSelected({ shadow: sh })}
                      >
                        {sh.toUpperCase()}
                      </button>
                    ))}
                  </div>

                  <div className="sw-insp-row-between" style={{ marginTop: 8 }}>
                    <span className="sw-insp-label">Opacity</span>
                    <span className="sw-insp-val br-tabular">{single?.opacity ?? 100}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={single?.opacity ?? 100}
                    className="sw-range"
                    onChange={(e) => patchSelected({ opacity: Number(e.target.value) })}
                  />
                </div>

                {/* Click-to-Reveal Build Order */}
                <div className="sw-insp-section">
                  <div className="sw-insp-row-between">
                    <span className="sw-insp-label">Build Order (Click Reveal)</span>
                    <span className="sw-insp-val br-tabular">
                      {(single?.buildOrder ?? 0) === 0 ? 'On Slide' : `Click #${single?.buildOrder}`}
                    </span>
                  </div>
                  <div className="sw-build-stepper">
                    {[0, 1, 2, 3, 4, 5].map((step) => (
                      <button
                        key={step}
                        type="button"
                        className="sw-chip-btn br-tabular"
                        data-active={(single?.buildOrder ?? 0) === step}
                        onClick={() => patchSelected({ buildOrder: step })}
                      >
                        {step === 0 ? 'Auto' : step}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {/* ======================== TAB 2: SLIDE & THEME ======================== */}
        {activeTab === 'slide' && (
          <>
            <div className="sw-insp-section">
              <div className="sw-insp-label">Deck Theme</div>
              <div className="sw-theme-cards">
                {SLIDE_THEME_ORDER.map((id) => {
                  const t = SLIDE_THEMES[id];
                  const active = deck.theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      className="sw-theme-card"
                      data-active={active}
                      onClick={() => onThemeChange(id)}
                    >
                      <span
                        className="sw-theme-preview"
                        style={{ background: t.bg, borderColor: t.border }}
                      >
                        <span className="sw-theme-dot" style={{ background: t.ink }} />
                        <span className="sw-theme-dot" style={{ background: t.accent }} />
                      </span>
                      <span className="sw-theme-card-info">
                        <strong>{t.name}</strong>
                        <small>{t.tagline}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sw-insp-section">
              <div className="sw-insp-label">Slide Transition</div>
              <div className="sw-trans-grid">
                {SLIDE_TRANSITIONS.map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    className="sw-trans-card"
                    data-active={deck.transition === tr.id}
                    onClick={() => onTransitionChange(tr.id)}
                  >
                    <strong>{tr.label}</strong>
                    <small>{tr.desc}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="sw-insp-section">
              <div className="sw-insp-label">Slide Background Override</div>
              <div className="sw-shadow-row">
                {(['theme', 'solid', 'gradient', 'image'] as const).map((bgType) => (
                  <button
                    key={bgType}
                    type="button"
                    className="sw-chip-btn"
                    data-active={(slide.background?.type ?? 'theme') === bgType}
                    onClick={() => {
                      if (bgType === 'theme') {
                        onUpdateSlide({ background: undefined });
                      } else if (bgType === 'solid') {
                        onUpdateSlide({ background: { type: 'solid', value: palette.surface } });
                      } else if (bgType === 'gradient') {
                        onUpdateSlide({
                          background: { type: 'gradient', value: SLIDE_GRADIENTS[0].value },
                        });
                      } else {
                        onUpdateSlide({ background: { type: 'image', value: '' } });
                      }
                    }}
                  >
                    {bgType[0].toUpperCase() + bgType.slice(1)}
                  </button>
                ))}
              </div>

              {slide.background?.type === 'solid' && (
                <div className="sw-swatch-row" style={{ marginTop: 8 }}>
                  {FILL_SWATCHES.map((sw) => (
                    <button
                      key={sw.value}
                      type="button"
                      className="sw-mini-swatch"
                      data-active={slide.background?.value === sw.value}
                      style={{ background: sw.value }}
                      onClick={() => onUpdateSlide({ background: { type: 'solid', value: sw.value } })}
                    />
                  ))}
                  <input
                    type="color"
                    className="sw-mini-color"
                    value={slide.background.value || palette.bg}
                    onChange={(e) =>
                      onUpdateSlide({ background: { type: 'solid', value: e.target.value } })
                    }
                  />
                </div>
              )}

              {slide.background?.type === 'gradient' && (
                <div className="sw-grad-grid">
                  {SLIDE_GRADIENTS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      className="sw-grad-swatch"
                      data-active={slide.background?.value === g.value}
                      style={{ background: g.value }}
                      title={g.label}
                      onClick={() => onUpdateSlide({ background: { type: 'gradient', value: g.value } })}
                    />
                  ))}
                </div>
              )}

              {slide.background?.type === 'image' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                  <button
                    type="button"
                    className="br-btn br-btn-subtle br-btn-xs"
                    onClick={onOpenHoardBgPicker}
                  >
                    <FolderOpen size={12} /> Choose Background from Hoard…
                  </button>
                  <input
                    type="url"
                    className="br-input br-input-sm"
                    placeholder="Or paste background image URL…"
                    value={slide.background.value}
                    onChange={(e) =>
                      onUpdateSlide({ background: { type: 'image', value: e.target.value } })
                    }
                  />
                </div>
              )}
            </div>

            <div className="sw-insp-section">
              <div className="sw-insp-row-between">
                <span className="sw-insp-label">Slide Accent Override</span>
                <button
                  type="button"
                  className="sw-link-reset"
                  onClick={() => onUpdateSlide({ accentOverride: undefined })}
                >
                  Theme Default
                </button>
              </div>
              <div className="sw-swatch-row">
                {ACCENT_SWATCHES.map((sw) => (
                  <button
                    key={sw.value}
                    type="button"
                    className="sw-mini-swatch"
                    data-active={slide.accentOverride === sw.value}
                    style={{ background: sw.value }}
                    title={sw.label}
                    onClick={() => onUpdateSlide({ accentOverride: sw.value })}
                  />
                ))}
              </div>
            </div>

            <div className="sw-insp-section">
              <div className="sw-insp-label">Replace Slide Layout</div>
              <div className="sw-layout-grid">
                {SLIDE_LAYOUTS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    className="sw-layout-btn"
                    data-active={slide.layout === l.id}
                    onClick={() => onApplySlideLayout(l.id)}
                  >
                    <strong>{l.label}</strong>
                    <small>{l.desc}</small>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* ======================== TAB 3: LAYERS ======================== */}
        {activeTab === 'layers' && (
          <div className="sw-insp-section">
            <div className="sw-insp-row-between" style={{ marginBottom: 8 }}>
              <span className="sw-insp-label">Z-Order (Top First)</span>
              {selectedElements.length > 0 && (
                <div style={{ display: 'flex', gap: 2 }}>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    title="Bring to Front"
                    onClick={() => onReorderZ('front')}
                  >
                    <ArrowUpToLine size={12} />
                  </button>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    title="Bring Forward"
                    onClick={() => onReorderZ('forward')}
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    title="Send Backward"
                    onClick={() => onReorderZ('backward')}
                  >
                    <ArrowDown size={12} />
                  </button>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    title="Send to Back"
                    onClick={() => onReorderZ('back')}
                  >
                    <ArrowDownToLine size={12} />
                  </button>
                </div>
              )}
            </div>

            {slide.elements.length === 0 ? (
              <div className="sw-insp-empty" style={{ padding: '24px 8px' }}>
                <div className="sw-insp-empty-sub">
                  This slide has no layers yet. Insert Text, Shapes, Charts, or Tables from the top bar.
                </div>
              </div>
            ) : (
              <div className="sw-layers-list">
                {[...slide.elements]
                  .map((el, origIdx) => ({ el, origIdx }))
                  .reverse()
                  .map(({ el, origIdx }) => {
                    const active = selectedIds.has(el.id);
                    const preview =
                      el.kind === 'chart'
                        ? el.chartConfig?.title || 'Chart'
                        : el.kind === 'icon'
                          ? el.iconName || 'Icon'
                          : el.kind === 'table'
                            ? `${el.tableRows?.length ?? 0}×${el.tableRows?.[0]?.length ?? 0} Table`
                            : stripHtmlToPlain(el.content).split('\n')[0]?.trim() ||
                              getElementKindLabel(el.kind);

                    return (
                      <div
                        key={el.id}
                        className="sw-layer-row"
                        data-active={active}
                        draggable
                        onDragStart={() => setDragLayerIdx(origIdx)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (dragLayerIdx !== null && dragLayerIdx !== origIdx) {
                            onMoveLayerIndex(dragLayerIdx, origIdx);
                          }
                          setDragLayerIdx(null);
                        }}
                        onDragEnd={() => setDragLayerIdx(null)}
                        onClick={(e) => {
                          if (e.shiftKey) {
                            const next = new Set(selectedIds);
                            if (next.has(el.id)) next.delete(el.id);
                            else next.add(el.id);
                            onSelectIds(next);
                          } else {
                            onSelectIds(new Set([el.id]));
                          }
                        }}
                      >
                        <span className="sw-layer-kind">{getElementKindLabel(el.kind)}</span>
                        <span className="sw-layer-name">{preview}</span>
                        {el.groupId && <span className="sw-layer-tag">Grp</span>}
                        {(el.buildOrder ?? 0) > 0 && (
                          <span className="sw-layer-tag sw-layer-build br-tabular">
                            #{el.buildOrder}
                          </span>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
