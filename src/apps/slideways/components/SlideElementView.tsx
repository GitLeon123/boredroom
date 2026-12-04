import { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Image as ImageIcon,
  Italic,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
  Underline,
} from 'lucide-react';
import type { SlideElement } from '@/core';
import { sanitizeInlineHtml, stripHtmlToPlain } from '../cellmateSync';
import { TEXT_SWATCHES, type SlideThemePalette } from '../types';
import { SlideChartSvg } from './SlideChartSvg';
import { SlideCodeBlock } from './SlideCodeBlock';
import { SlideIconGlyph } from './SlideIconGlyph';
import { useBlobImageUrl } from './useBlobImageUrl';

export interface SlideElementViewProps {
  element: SlideElement;
  palette: SlideThemePalette;
  accent: string;
  isSelected?: boolean;
  isEditing?: boolean;
  interactive?: boolean;
  onUpdate?: (patch: Partial<SlideElement>) => void;
  onFinishEdit?: () => void;
  onRefreshLinkedChart?: (elementId: string) => void;
  refreshingChart?: boolean;
  onOpenImagePicker?: (elementId: string) => void;
}

function getShadowCss(shadow?: SlideElement['shadow']): string | undefined {
  switch (shadow) {
    case 'sm':
      return '0 3px 12px rgba(0, 0, 0, 0.08)';
    case 'md':
      return '0 10px 28px rgba(0, 0, 0, 0.14)';
    case 'lg':
      return '0 22px 54px rgba(0, 0, 0, 0.22)';
    default:
      return undefined;
  }
}

interface RichInlineEditorProps {
  element: SlideElement;
  color: string;
  fontFamily: string;
  onCommit: (html: string) => void;
  onAlignChange: (align: SlideElement['align']) => void;
  onFinish: () => void;
}

function RichInlineEditor({
  element,
  color,
  fontFamily,
  onCommit,
  onAlignChange,
  onFinish,
}: RichInlineEditorProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [showColorRow, setShowColorRow] = useState(false);

  useEffect(() => {
    const node = editorRef.current;
    if (!node) return;
    node.innerHTML = sanitizeInlineHtml(element.content || '');
    node.focus();
    // Place caret at end
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(node);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [element.id]);

  const execFmt = (cmd: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, value);
    if (editorRef.current) {
      onCommit(sanitizeInlineHtml(editorRef.current.innerHTML));
    }
  };

  return (
    <div
      className="sw-inline-rich-wrap"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Floating Mini Inline Formatting Toolbar */}
      <div
        className="sw-inline-toolbar"
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="sw-inline-tb-btn"
          title="Bold (⌘B)"
          onClick={() => execFmt('bold')}
        >
          <Bold size={13} />
        </button>
        <button
          type="button"
          className="sw-inline-tb-btn"
          title="Italic (⌘I)"
          onClick={() => execFmt('italic')}
        >
          <Italic size={13} />
        </button>
        <button
          type="button"
          className="sw-inline-tb-btn"
          title="Underline (⌘U)"
          onClick={() => execFmt('underline')}
        >
          <Underline size={13} />
        </button>
        <span className="sw-inline-tb-sep" />
        <button
          type="button"
          className="sw-inline-tb-btn"
          data-active={element.align === 'left'}
          title="Align Left"
          onClick={() => onAlignChange('left')}
        >
          <AlignLeft size={13} />
        </button>
        <button
          type="button"
          className="sw-inline-tb-btn"
          data-active={element.align === 'center'}
          title="Align Center"
          onClick={() => onAlignChange('center')}
        >
          <AlignCenter size={13} />
        </button>
        <button
          type="button"
          className="sw-inline-tb-btn"
          data-active={element.align === 'right'}
          title="Align Right"
          onClick={() => onAlignChange('right')}
        >
          <AlignRight size={13} />
        </button>
        <span className="sw-inline-tb-sep" />
        <button
          type="button"
          className="sw-inline-tb-btn"
          title="Text Color"
          onClick={() => setShowColorRow((v) => !v)}
        >
          <span
            className="sw-inline-color-dot"
            style={{ background: element.textColor || color }}
          />
        </button>
        <button
          type="button"
          className="sw-inline-tb-btn"
          title="Insert Link"
          onClick={() => {
            const url = window.prompt('Link URL (https://…):', 'https://');
            if (url && /^https?:\/\//i.test(url.trim())) {
              execFmt('createLink', url.trim());
            }
          }}
        >
          <Link2 size={13} />
        </button>

        {showColorRow && (
          <div className="sw-inline-color-pop">
            {TEXT_SWATCHES.map((sw) => (
              <button
                key={sw.value}
                type="button"
                className="sw-inline-swatch"
                style={{ background: sw.value }}
                title={sw.label}
                onClick={() => {
                  execFmt('foreColor', sw.value);
                  setShowColorRow(false);
                }}
              />
            ))}
          </div>
        )}
      </div>

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        className="sw-inline-editable"
        style={{
          fontSize: element.fontSize,
          textAlign: element.align,
          fontWeight: element.bold ? 700 : element.kind === 'heading' ? 700 : 400,
          fontStyle: element.italic ? 'italic' : 'normal',
          color,
          fontFamily,
        }}
        onInput={(e) => {
          onCommit(sanitizeInlineHtml(e.currentTarget.innerHTML));
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            onCommit(sanitizeInlineHtml(e.currentTarget.innerHTML));
            onFinish();
          }
        }}
      />
    </div>
  );
}

export function SlideElementView({
  element,
  palette,
  accent,
  isSelected = false,
  isEditing = false,
  interactive = true,
  onUpdate,
  onFinishEdit,
  onRefreshLinkedChart,
  refreshingChart = false,
  onOpenImagePicker,
}: SlideElementViewProps) {
  const imageSrc = useBlobImageUrl(
    element.kind === 'image' ? element.imageBlobId : undefined,
    element.kind === 'image' ? element.imageUrl : undefined,
  );

  const inkColor = element.textColor || palette.ink;
  const shadow = getShadowCss(element.shadow);
  const strokeBorder =
    element.strokeWidth && element.strokeWidth > 0
      ? `${element.strokeWidth}px solid ${element.strokeColor || palette.border}`
      : undefined;

  switch (element.kind) {
    case 'heading':
    case 'text': {
      const isHeading = element.kind === 'heading';
      const fontFamily = isHeading ? palette.fontDisplay : palette.fontBody;
      const plain = stripHtmlToPlain(element.content || '');
      const isEmpty = plain.trim().length === 0;

      if (isEditing && onUpdate) {
        return (
          <div
            className="sw-el-box sw-el-text-box"
            style={{
              background: element.fillColor || 'transparent',
              borderRadius: element.borderRadius ?? 6,
              border: strokeBorder,
              boxShadow: shadow,
            }}
          >
            <RichInlineEditor
              element={element}
              color={inkColor}
              fontFamily={fontFamily}
              onCommit={(html) => onUpdate({ content: html })}
              onAlignChange={(align) => onUpdate({ align })}
              onFinish={() => onFinishEdit?.()}
            />
          </div>
        );
      }

      return (
        <div
          className={`sw-el-box sw-el-text-box ${isEmpty ? 'is-placeholder' : ''}`}
          style={{
            background: element.fillColor || 'transparent',
            borderRadius: element.borderRadius ?? 6,
            border: strokeBorder,
            boxShadow: shadow,
            fontSize: element.fontSize,
            textAlign: element.align,
            fontWeight: element.bold !== undefined ? (element.bold ? 700 : 400) : isHeading ? 700 : 400,
            fontStyle: element.italic ? 'italic' : 'normal',
            color: isEmpty ? palette.muted : inkColor,
            fontFamily,
          }}
        >
          {isEmpty ? (
            <span style={{ opacity: 0.55 }}>{element.placeholder || (isHeading ? 'Heading' : 'Text')}</span>
          ) : (
            <div
              className="sw-rich-html"
              dangerouslySetInnerHTML={{ __html: sanitizeInlineHtml(element.content) }}
            />
          )}
        </div>
      );
    }

    case 'bullet_list': {
      const plain = stripHtmlToPlain(element.content || '');
      if (isEditing && onUpdate) {
        return (
          <textarea
            className="sw-el-textarea"
            style={{
              fontSize: element.fontSize,
              textAlign: element.align,
              fontWeight: element.bold ? 700 : 400,
              fontStyle: element.italic ? 'italic' : 'normal',
              color: inkColor,
              fontFamily: palette.fontBody,
            }}
            value={plain}
            autoFocus
            placeholder="One bullet per line…"
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => onUpdate({ content: e.target.value })}
            onBlur={() => onFinishEdit?.()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') onFinishEdit?.();
            }}
          />
        );
      }

      const items = plain
        .split('\n')
        .map((l) => l.replace(/^\s*[-*•]\s*/, '').trim())
        .filter(Boolean);

      return (
        <div
          className="sw-el-box sw-el-bullets"
          style={{
            background: element.fillColor || 'transparent',
            borderRadius: element.borderRadius ?? 8,
            border: strokeBorder,
            boxShadow: shadow,
            fontSize: element.fontSize,
            textAlign: element.align,
            fontWeight: element.bold ? 700 : 400,
            fontStyle: element.italic ? 'italic' : 'normal',
            color: inkColor,
            fontFamily: palette.fontBody,
          }}
        >
          {items.length === 0 ? (
            <div style={{ color: palette.muted, opacity: 0.6 }}>Double-click to add bullets…</div>
          ) : (
            <ul className="sw-bullet-ul">
              {items.map((item, idx) => (
                <li key={idx} className="sw-bullet-li">
                  <span className="sw-bullet-dot" style={{ background: accent }} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    case 'rounded_card': {
      const plain = stripHtmlToPlain(element.content || '');
      return (
        <div
          className="sw-el-box sw-el-card"
          style={{
            background: element.fillColor || palette.surface,
            color: inkColor,
            borderRadius: element.borderRadius ?? 14,
            border: strokeBorder ?? `1px solid ${palette.border}`,
            boxShadow: shadow,
            fontSize: element.fontSize,
            textAlign: element.align,
            fontWeight: element.bold ? 700 : 400,
            fontStyle: element.italic ? 'italic' : 'normal',
            fontFamily: palette.fontBody,
          }}
        >
          {isEditing && onUpdate ? (
            <textarea
              className="sw-el-textarea"
              style={{
                fontSize: element.fontSize,
                textAlign: element.align,
                color: inkColor,
                fontWeight: element.bold ? 700 : 400,
              }}
              value={plain}
              autoFocus
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => onUpdate({ content: e.target.value })}
              onBlur={() => onFinishEdit?.()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') onFinishEdit?.();
              }}
            />
          ) : (
            <div className="sw-card-text">{plain}</div>
          )}
        </div>
      );
    }

    case 'metric_card': {
      const plain = stripHtmlToPlain(element.content || '');
      const lines = plain.split('\n');
      const kpi = lines[0] || '0';
      const label = lines.slice(1).join('\n');

      return (
        <div
          className="sw-el-box sw-el-metric"
          style={{
            background: element.fillColor || palette.surface,
            borderRadius: element.borderRadius ?? 14,
            border: strokeBorder ?? `1px solid ${palette.border}`,
            boxShadow: shadow,
            textAlign: element.align,
            fontFamily: palette.fontBody,
          }}
        >
          {isEditing && onUpdate ? (
            <textarea
              className="sw-el-textarea"
              style={{ fontSize: 18, color: inkColor }}
              value={plain}
              autoFocus
              placeholder={'+42%\nMetric description'}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => onUpdate({ content: e.target.value })}
              onBlur={() => onFinishEdit?.()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') onFinishEdit?.();
              }}
            />
          ) : (
            <>
              <div
                className="sw-metric-val br-tabular"
                style={{
                  fontSize: element.fontSize || 40,
                  color: element.textColor || accent,
                  fontFamily: palette.fontDisplay,
                }}
              >
                {kpi}
              </div>
              {label && (
                <div className="sw-metric-sub" style={{ color: palette.muted }}>
                  {label}
                </div>
              )}
            </>
          )}
        </div>
      );
    }

    case 'pill_badge': {
      const plain = stripHtmlToPlain(element.content || '');
      return (
        <div
          className="sw-el-box sw-el-pill"
          style={{
            background: element.fillColor || accent,
            color: element.textColor || '#FFFFFF',
            borderRadius: element.borderRadius ?? 999,
            border: strokeBorder,
            boxShadow: shadow,
            fontSize: element.fontSize || 13,
            fontWeight: element.bold !== false ? 700 : 500,
          }}
        >
          {isEditing && onUpdate ? (
            <input
              type="text"
              className="sw-el-input-inline"
              style={{
                color: element.textColor || '#FFFFFF',
                fontSize: element.fontSize || 13,
                textAlign: 'center',
              }}
              value={plain}
              autoFocus
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => onUpdate({ content: e.target.value })}
              onBlur={() => onFinishEdit?.()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter' || e.key === 'Escape') onFinishEdit?.();
              }}
            />
          ) : (
            <span>{plain || 'BADGE'}</span>
          )}
        </div>
      );
    }

    case 'circle': {
      const plain = stripHtmlToPlain(element.content || '');
      return (
        <div
          className="sw-el-box sw-el-circle"
          style={{
            background: element.fillColor || accent,
            color: element.textColor || '#FFFFFF',
            border: strokeBorder,
            boxShadow: shadow,
            fontSize: element.fontSize || 18,
            fontWeight: element.bold ? 700 : 500,
          }}
        >
          {isEditing && onUpdate ? (
            <input
              type="text"
              className="sw-el-input-inline"
              style={{
                color: element.textColor || '#FFFFFF',
                fontSize: element.fontSize || 18,
                textAlign: 'center',
              }}
              value={plain}
              autoFocus
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => onUpdate({ content: e.target.value })}
              onBlur={() => onFinishEdit?.()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter' || e.key === 'Escape') onFinishEdit?.();
              }}
            />
          ) : (
            <span>{plain}</span>
          )}
        </div>
      );
    }

    case 'arrow':
    case 'line': {
      const col = element.strokeColor || element.fillColor || accent;
      const sw = element.strokeWidth ?? 3.5;
      const w = Math.max(24, element.w);
      const h = Math.max(12, element.h);
      const cy = h / 2;
      const headSize = Math.min(18, Math.max(9, sw * 3.2));

      return (
        <div className="sw-el-box sw-el-vector">
          <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" style={{ overflow: 'visible' }}>
            <line
              x1={2}
              y1={cy}
              x2={element.kind === 'arrow' ? Math.max(6, w - headSize * 0.7) : w - 2}
              y2={cy}
              stroke={col}
              strokeWidth={sw}
              strokeLinecap="round"
            />
            {element.kind === 'arrow' && (
              <polyline
                points={`${Math.max(4, w - headSize)},${cy - headSize * 0.62} ${w - 2},${cy} ${Math.max(4, w - headSize)},${cy + headSize * 0.62}`}
                fill="none"
                stroke={col}
                strokeWidth={sw}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>
        </div>
      );
    }

    case 'table': {
      const rows = element.tableRows && element.tableRows.length > 0
        ? element.tableRows
        : [
            ['Column A', 'Column B'],
            ['Value 1', 'Value 2'],
          ];
      const canEditCells = interactive && (isSelected || isEditing) && Boolean(onUpdate);

      const updateCell = (rIdx: number, cIdx: number, val: string) => {
        if (!onUpdate) return;
        const next = rows.map((row, ri) =>
          ri === rIdx ? row.map((cell, ci) => (ci === cIdx ? val : cell)) : row,
        );
        onUpdate({ tableRows: next });
      };

      const addRow = () => {
        if (!onUpdate) return;
        const cols = rows[0]?.length ?? 2;
        onUpdate({ tableRows: [...rows, Array.from({ length: cols }, () => '')] });
      };

      const removeRow = () => {
        if (!onUpdate || rows.length <= 1) return;
        onUpdate({ tableRows: rows.slice(0, -1) });
      };

      const addCol = () => {
        if (!onUpdate) return;
        onUpdate({
          tableRows: rows.map((row, rIdx) => [...row, rIdx === 0 ? `Col ${row.length + 1}` : '']),
        });
      };

      const removeCol = () => {
        if (!onUpdate || (rows[0]?.length ?? 0) <= 1) return;
        onUpdate({ tableRows: rows.map((row) => row.slice(0, -1)) });
      };

      return (
        <div
          className="sw-el-box sw-el-table-wrap"
          style={{
            borderRadius: element.borderRadius ?? 10,
            border: strokeBorder ?? `1px solid ${palette.border}`,
            background: element.fillColor || palette.bg,
            boxShadow: shadow,
          }}
        >
          <table
            className="sw-table"
            style={{
              fontSize: element.fontSize || 14,
              color: inkColor,
              borderColor: palette.border,
            }}
          >
            <tbody>
              {rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  style={{
                    background:
                      rIdx === 0
                        ? palette.surface
                        : rIdx % 2 === 1
                          ? 'transparent'
                          : palette.isDark
                            ? 'rgba(255,255,255,0.02)'
                            : 'rgba(0,0,0,0.015)',
                  }}
                >
                  {row.map((cell, cIdx) => {
                    const CellTag = rIdx === 0 ? 'th' : 'td';
                    return (
                      <CellTag
                        key={cIdx}
                        style={{ borderColor: palette.border, textAlign: element.align }}
                      >
                        {canEditCells ? (
                          <input
                            type="text"
                            className="sw-table-cell-input"
                            style={{
                              fontWeight: rIdx === 0 ? 600 : 400,
                              color: inkColor,
                              textAlign: element.align,
                            }}
                            value={cell}
                            onPointerDown={(e) => e.stopPropagation()}
                            onChange={(e) => updateCell(rIdx, cIdx, e.target.value)}
                            onKeyDown={(e) => e.stopPropagation()}
                          />
                        ) : (
                          <span style={{ fontWeight: rIdx === 0 ? 600 : 400 }}>{cell}</span>
                        )}
                      </CellTag>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>

          {canEditCells && (
            <div
              className="sw-table-quick-bar"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button type="button" onClick={addRow} title="Add row">
                <Plus size={11} /> Row
              </button>
              <button
                type="button"
                onClick={removeRow}
                disabled={rows.length <= 1}
                title="Remove last row"
              >
                <Trash2 size={10} /> Row
              </button>
              <button type="button" onClick={addCol} title="Add column">
                <Plus size={11} /> Col
              </button>
              <button
                type="button"
                onClick={removeCol}
                disabled={(rows[0]?.length ?? 0) <= 1}
                title="Remove last column"
              >
                <Trash2 size={10} /> Col
              </button>
            </div>
          )}
        </div>
      );
    }

    case 'chart': {
      const cfg = element.chartConfig ?? {
        kind: 'bar',
        title: 'Chart',
        data: [
          { label: 'A', value: 40 },
          { label: 'B', value: 70 },
          { label: 'C', value: 55 },
        ],
      };

      return (
        <div
          className="sw-el-box sw-el-chart"
          style={{
            background: element.fillColor || palette.surface,
            borderRadius: element.borderRadius ?? 12,
            border: strokeBorder ?? `1px solid ${palette.border}`,
            boxShadow: shadow,
          }}
        >
          <SlideChartSvg
            config={cfg}
            width={element.w}
            height={element.h}
            palette={palette}
            accent={accent}
            interactive={interactive}
          />
          {interactive && cfg.linkedSheet && onRefreshLinkedChart && (
            <button
              type="button"
              className="sw-chart-sync-pill"
              title={`Live linked to Cellmate sheet "${cfg.linkedSheet.sheetName}" — click to refresh`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onRefreshLinkedChart(element.id);
              }}
            >
              <RefreshCw size={11} className={refreshingChart ? 'sw-spin' : undefined} />
              <span>Cellmate · {cfg.linkedSheet.sheetName}</span>
            </button>
          )}
        </div>
      );
    }

    case 'image': {
      return (
        <div
          className="sw-el-box sw-el-image"
          style={{
            borderRadius: element.borderRadius ?? 10,
            border: strokeBorder ?? (!imageSrc ? `1.5px dashed ${palette.border}` : undefined),
            background: !imageSrc ? palette.surface : undefined,
            boxShadow: shadow,
          }}
        >
          {imageSrc ? (
            <img
              src={imageSrc}
              alt={element.content || 'Slide image'}
              className="sw-image-img"
              draggable={false}
            />
          ) : (
            <div className="sw-image-placeholder" style={{ color: palette.muted }}>
              <ImageIcon size={28} strokeWidth={1.6} />
              <span>{element.content || 'No image selected'}</span>
              {interactive && onOpenImagePicker && (
                <button
                  type="button"
                  className="sw-img-pick-btn"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenImagePicker(element.id);
                  }}
                >
                  Choose Image…
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    case 'code': {
      return (
        <div
          className="sw-el-box sw-el-code"
          style={{
            borderRadius: element.borderRadius ?? 12,
            boxShadow: shadow,
          }}
        >
          <SlideCodeBlock
            code={element.content || ''}
            lang={element.codeLang || 'typescript'}
            fontSize={element.fontSize || 14}
            isEditing={isEditing}
            onChange={onUpdate ? (next) => onUpdate({ content: next }) : undefined}
            onBlur={onFinishEdit}
          />
        </div>
      );
    }

    case 'icon': {
      const iconSize = Math.max(20, Math.round(Math.min(element.w, element.h) * 0.54));
      return (
        <div
          className="sw-el-box sw-el-icon"
          style={{
            background: element.fillColor || 'transparent',
            borderRadius: element.borderRadius ?? 20,
            border: strokeBorder,
            boxShadow: shadow,
            color: element.textColor || accent,
          }}
        >
          <SlideIconGlyph
            name={element.iconName || 'Sparkles'}
            size={iconSize}
            color={element.textColor || accent}
          />
        </div>
      );
    }
  }
}
