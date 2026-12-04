import DOMPurify from 'dompurify';
import type { CellmateWorkbook, SlideDeck, SlideElement } from '@/core';
import { evaluateWorkbook, formatA1, parseNumericText, parseRangeA1 } from '@/engines/formulas';
import type { DriveService } from '@/storage';
import { CHART_PALETTE, SLIDE_THEMES, STAGE_HEIGHT, STAGE_WIDTH } from './types';

// ---------------------------------------------------------------------------
// Safe Inline Rich-Text Sanitizer (for Slideways heading/text inline HTML)
// ---------------------------------------------------------------------------

const ALLOWED_INLINE_TAGS = new Set([
  'b', 'strong', 'i', 'em', 'u', 's', 'span', 'a', 'br', 'div', 'p', 'font',
]);

const domPurifyIntact = (() => {
  try {
    return (
      typeof DOMPurify?.sanitize === 'function' &&
      DOMPurify.isSupported &&
      DOMPurify.sanitize('<b>ok</b>', { ALLOWED_TAGS: ['b'] }) === '<b>ok</b>'
    );
  } catch {
    return false;
  }
})();

export function sanitizeInlineHtml(raw: string): string {
  if (!raw) return '';
  // Defensive pre-strip eliminates script/iframe/style/event handlers across all DOM engines
  const preStripped = raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');

  if (domPurifyIntact) {
    return DOMPurify.sanitize(preStripped, {
      ALLOWED_TAGS: Array.from(ALLOWED_INLINE_TAGS),
      ALLOWED_ATTR: ['style', 'href', 'target', 'rel', 'color'],
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'style'],
    });
  }

  // Fallback allowlist filter for non-browser DOM environments (e.g., happy-dom)
  return preStripped.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (match, tag: string) =>
    ALLOWED_INLINE_TAGS.has(tag.toLowerCase()) ? match : '',
  );
}

export function stripHtmlToPlain(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

// ---------------------------------------------------------------------------
// Live Cellmate Chart Sync
// ---------------------------------------------------------------------------

export interface CellmateRefreshResult {
  ok: true;
  chartConfig: NonNullable<SlideElement['chartConfig']>;
  workbookTitle: string;
  pointCount: number;
}

export interface CellmateRefreshError {
  ok: false;
  reason: string;
}

export function extractChartFromWorkbook(
  workbook: CellmateWorkbook,
  sheetName: string,
  chartId: string,
  prevConfig: NonNullable<SlideElement['chartConfig']>,
): CellmateRefreshResult | CellmateRefreshError {
  const sheet =
    workbook.sheets.find((s) => s.name === sheetName) ??
    workbook.sheets[workbook.activeSheet] ??
    workbook.sheets[0];

  if (!sheet) {
    return { ok: false, reason: 'Source sheet no longer exists in workbook.' };
  }

  const sheetChart = sheet.charts.find((c) => c.id === chartId) ?? sheet.charts[0];
  if (!sheetChart) {
    return { ok: false, reason: `Chart "${chartId}" was not found on sheet "${sheet.name}".` };
  }

  const labelRange = parseRangeA1(sheetChart.labelRange);
  const firstSeries = sheetChart.seriesRanges[0];
  const valueRange = firstSeries ? parseRangeA1(firstSeries.range) : null;
  if (!labelRange || !valueRange) {
    return { ok: false, reason: 'Source chart has invalid cell ranges.' };
  }

  const { engine } = evaluateWorkbook(workbook);

  const labelSheet = labelRange.sheet ?? sheet.name;
  const valSheet = valueRange.sheet ?? sheet.name;

  const labels: string[] = [];
  for (let r = labelRange.start.row; r <= labelRange.end.row; r++) {
    for (let c = labelRange.start.col; c <= labelRange.end.col; c++) {
      const ref = formatA1(r, c);
      const disp = engine.getDisplayValue(labelSheet, ref, sheet.cells[ref]?.style);
      labels.push(disp || ref);
    }
  }

  const values: number[] = [];
  for (let r = valueRange.start.row; r <= valueRange.end.row; r++) {
    for (let c = valueRange.start.col; c <= valueRange.end.col; c++) {
      const ref = formatA1(r, c);
      const val = engine.getValue(valSheet, ref);
      if (val.type === 'number') {
        values.push(val.value);
      } else if (val.type === 'text') {
        values.push(parseNumericText(val.value) ?? 0);
      } else {
        values.push(0);
      }
    }
  }

  const count = Math.min(labels.length, values.length);
  if (count === 0) {
    return { ok: false, reason: 'No data points found in the linked Cellmate ranges.' };
  }

  const data = Array.from({ length: count }, (_, i) => ({
    label: labels[i],
    value: Math.round(values[i] * 100) / 100,
    color:
      prevConfig.data[i]?.color ??
      firstSeries?.color ??
      CHART_PALETTE[i % CHART_PALETTE.length],
  }));

  const mappedKind: NonNullable<SlideElement['chartConfig']>['kind'] =
    sheetChart.kind === 'line'
      ? 'line'
      : sheetChart.kind === 'area'
        ? 'area'
        : sheetChart.kind === 'pie'
          ? 'pie'
          : sheetChart.kind === 'donut'
            ? 'donut'
            : 'bar';

  return {
    ok: true,
    workbookTitle: workbook.title,
    pointCount: count,
    chartConfig: {
      ...prevConfig,
      kind: prevConfig.kind || mappedKind,
      title: sheetChart.title || prevConfig.title,
      data,
      linkedSheet: prevConfig.linkedSheet,
    },
  };
}

export async function refreshLinkedChartFromCellmate(
  drive: DriveService,
  chartConfig: NonNullable<SlideElement['chartConfig']>,
): Promise<CellmateRefreshResult | CellmateRefreshError> {
  if (!chartConfig.linkedSheet) {
    return { ok: false, reason: 'This chart is not linked to a Cellmate workbook.' };
  }
  const { fileId, sheetName, chartId } = chartConfig.linkedSheet;
  const workbook = await drive.getDocument<CellmateWorkbook>(fileId);
  if (!workbook) {
    return { ok: false, reason: 'Linked Cellmate workbook was deleted or not found in Hoard.' };
  }
  return extractChartFromWorkbook(workbook, sheetName, chartId, chartConfig);
}

// ---------------------------------------------------------------------------
// Blob Hydration for Self-Contained PDF & HTML Exports
// ---------------------------------------------------------------------------

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('Failed reading image blob'));
    reader.readAsDataURL(blob);
  });
}

export async function hydrateDeckBlobsForExport(
  deck: SlideDeck,
  drive: DriveService,
): Promise<SlideDeck> {
  const cache = new Map<string, string>();
  const slides = await Promise.all(
    deck.slides.map(async (slide) => {
      const elements = await Promise.all(
        slide.elements.map(async (el) => {
          if (el.kind !== 'image' || !el.imageBlobId) return el;
          let dataUrl = cache.get(el.imageBlobId);
          if (dataUrl === undefined) {
            const blob = await drive.getBlob(el.imageBlobId);
            dataUrl = blob ? await blobToDataUrl(blob) : '';
            cache.set(el.imageBlobId, dataUrl);
          }
          return dataUrl ? { ...el, imageUrl: dataUrl } : el;
        }),
      );
      return { ...slide, elements };
    }),
  );
  return { ...deck, slides };
}

// ---------------------------------------------------------------------------
// Self-Contained Interactive HTML5 Presentation Exporter
// ---------------------------------------------------------------------------

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderExportChartSvg(el: SlideElement, accent: string, ink: string, muted: string, border: string): string {
  const cfg = el.chartConfig;
  if (!cfg || cfg.data.length === 0) return '';
  const w = Math.max(120, el.w);
  const h = Math.max(100, el.h);
  const padL = 34;
  const padR = 20;
  const padT = 44;
  const padB = 34;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);
  const maxVal = Math.max(1, ...cfg.data.map((d) => Math.abs(d.value)));

  let body = `<text x="16" y="26" fill="${escapeHtml(ink)}" font-size="14" font-weight="600" font-family="Inter,system-ui,sans-serif">${escapeHtml(cfg.title || 'Chart')}</text>`;

  if (cfg.kind === 'pie' || cfg.kind === 'donut') {
    const total = Math.max(1, cfg.data.reduce((a, d) => a + Math.max(0, d.value), 0));
    const cx = padL + Math.min(plotW * 0.36, plotH * 0.45);
    const cy = padT + plotH / 2;
    const r = Math.max(24, Math.min(plotW * 0.32, plotH * 0.42));
    const innerR = cfg.kind === 'donut' ? r * 0.56 : 0;
    let startAngle = -Math.PI / 2;
    cfg.data.forEach((d, idx) => {
      const frac = Math.max(0, d.value) / total;
      const angle = frac * Math.PI * 2;
      const endAngle = startAngle + angle;
      const col = d.color || CHART_PALETTE[idx % CHART_PALETTE.length];
      const large = angle > Math.PI ? 1 : 0;
      const x1 = cx + r * Math.cos(startAngle);
      const y1 = cy + r * Math.sin(startAngle);
      const x2 = cx + r * Math.cos(endAngle);
      const y2 = cy + r * Math.sin(endAngle);
      if (innerR > 0) {
        const ix1 = cx + innerR * Math.cos(endAngle);
        const iy1 = cy + innerR * Math.sin(endAngle);
        const ix2 = cx + innerR * Math.cos(startAngle);
        const iy2 = cy + innerR * Math.sin(startAngle);
        body += `<path d="M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${innerR} ${innerR} 0 ${large} 0 ${ix2} ${iy2} Z" fill="${escapeHtml(col)}" />`;
      } else {
        body += `<path d="M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z" fill="${escapeHtml(col)}" />`;
      }
      const ly = padT + 14 + idx * 22;
      const lx = cx + r + 26;
      if (lx < w - 40 && ly < h - 12) {
        body += `<rect x="${lx}" y="${ly - 9}" width="10" height="10" rx="2" fill="${escapeHtml(col)}" />`;
        body += `<text x="${lx + 16}" y="${ly}" fill="${escapeHtml(ink)}" font-size="11" font-family="Inter,system-ui,sans-serif">${escapeHtml(d.label)} (${Math.round(frac * 100)}%)</text>`;
      }
      startAngle = endAngle;
    });
  } else if (cfg.kind === 'line' || cfg.kind === 'area') {
    const stepX = cfg.data.length > 1 ? plotW / (cfg.data.length - 1) : plotW;
    const pts = cfg.data.map((d, i) => ({
      x: padL + i * stepX,
      y: padT + plotH - (Math.max(0, d.value) / maxVal) * plotH,
      label: d.label,
    }));
    const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    body += `<line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="${escapeHtml(border)}" />`;
    if (cfg.kind === 'area' && pts.length > 1) {
      const areaPts = `${padL},${padT + plotH} ${poly} ${pts[pts.length - 1].x},${padT + plotH}`;
      body += `<polygon points="${areaPts}" fill="${escapeHtml(accent)}" fill-opacity="0.18" />`;
    }
    body += `<polyline fill="none" stroke="${escapeHtml(accent)}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${poly}" />`;
    for (const p of pts) {
      body += `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="${escapeHtml(accent)}" />`;
      body += `<text x="${p.x}" y="${padT + plotH + 18}" text-anchor="middle" fill="${escapeHtml(muted)}" font-size="10.5" font-family="Inter,system-ui,sans-serif">${escapeHtml(p.label)}</text>`;
    }
  } else {
    body += `<line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="${escapeHtml(border)}" />`;
    const slotW = plotW / cfg.data.length;
    const barW = Math.max(12, slotW * 0.56);
    cfg.data.forEach((d, idx) => {
      const bh = Math.max(3, (Math.max(0, d.value) / maxVal) * (plotH - 18));
      const bx = padL + idx * slotW + (slotW - barW) / 2;
      const by = padT + plotH - bh;
      const col = d.color || CHART_PALETTE[idx % CHART_PALETTE.length];
      body += `<rect x="${bx}" y="${by}" width="${barW}" height="${bh}" rx="5" fill="${escapeHtml(col)}" />`;
      body += `<text x="${bx + barW / 2}" y="${by - 6}" text-anchor="middle" fill="${escapeHtml(muted)}" font-size="10.5" font-weight="600" font-family="Inter,system-ui,sans-serif">${escapeHtml(String(d.value))}</text>`;
      body += `<text x="${bx + barW / 2}" y="${padT + plotH + 18}" text-anchor="middle" fill="${escapeHtml(muted)}" font-size="10.5" font-family="Inter,system-ui,sans-serif">${escapeHtml(d.label)}</text>`;
    });
  }

  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}

export function exportDeckToHtml(deck: SlideDeck): string {
  const palette = SLIDE_THEMES[deck.theme] ?? SLIDE_THEMES.minimal_light;
  const title = escapeHtml(deck.title || 'Slideways Presentation');

  const shadowCss = (shadow?: SlideElement['shadow']) => {
    if (shadow === 'sm') return '0 2px 10px rgba(0,0,0,0.08)';
    if (shadow === 'md') return '0 10px 28px rgba(0,0,0,0.14)';
    if (shadow === 'lg') return '0 20px 50px rgba(0,0,0,0.22)';
    return 'none';
  };

  const slidesHtml = deck.slides
    .map((slide, sIdx) => {
      const accent = slide.accentOverride || palette.accent;
      let bgStyle = `background:${palette.bg};`;
      if (slide.background?.type === 'solid' && slide.background.value) {
        bgStyle = `background:${escapeHtml(slide.background.value)};`;
      } else if (slide.background?.type === 'gradient' && slide.background.value) {
        bgStyle = `background:${escapeHtml(slide.background.value)};`;
      } else if (slide.background?.type === 'image' && slide.background.value) {
        bgStyle = `background:url("${escapeHtml(slide.background.value)}") center/cover no-repeat;`;
      }

      const elementsHtml = slide.elements
        .map((el) => {
          const rot = el.rotation ? `transform:rotate(${el.rotation}deg);` : '';
          const opacity = `opacity:${(el.opacity ?? 100) / 100};`;
          const baseStyle = `position:absolute;left:${el.x}px;top:${el.y}px;width:${el.w}px;height:${el.h}px;${rot}${opacity}box-sizing:border-box;`;
          const buildAttr = el.buildOrder && el.buildOrder > 0 ? ` data-build="${el.buildOrder}"` : '';
          const color = el.textColor || palette.ink;
          const border =
            el.strokeWidth && el.strokeWidth > 0
              ? `border:${el.strokeWidth}px solid ${escapeHtml(el.strokeColor || palette.border)};`
              : '';
          const radius =
            el.borderRadius !== undefined ? `border-radius:${el.borderRadius}px;` : '';
          const shadow = el.shadow && el.shadow !== 'none' ? `box-shadow:${shadowCss(el.shadow)};` : '';
          const typo = `font-size:${el.fontSize}px;text-align:${el.align};font-weight:${el.bold ? 700 : 400};font-style:${el.italic ? 'italic' : 'normal'};color:${escapeHtml(color)};`;

          let inner = '';
          let extra = '';

          switch (el.kind) {
            case 'heading':
            case 'text':
              extra = `${typo}${el.fillColor ? `background:${escapeHtml(el.fillColor)};` : ''}${radius}${border}${shadow}line-height:1.28;padding:4px 6px;white-space:pre-wrap;overflow-wrap:break-word;font-family:${el.kind === 'heading' ? 'Inter,system-ui,sans-serif' : 'Inter,system-ui,sans-serif'};`;
              inner = sanitizeInlineHtml(el.content || '');
              break;
            case 'bullet_list': {
              extra = `${typo}padding:4px 6px;line-height:1.5;`;
              const lines = stripHtmlToPlain(el.content)
                .split('\n')
                .map((l) => l.replace(/^\s*[-*•]\s*/, '').trim())
                .filter(Boolean);
              inner = `<ul style="margin:0;padding-left:24px;list-style:disc;">${lines
                .map((l) => `<li style="margin-bottom:10px;">${escapeHtml(l)}</li>`)
                .join('')}</ul>`;
              break;
            }
            case 'rounded_card':
              extra = `${typo}background:${escapeHtml(el.fillColor || palette.surface)};${border || `border:1px solid ${palette.border};`}border-radius:${el.borderRadius ?? 14}px;${shadow}padding:20px;white-space:pre-wrap;line-height:1.45;`;
              inner = escapeHtml(stripHtmlToPlain(el.content));
              break;
            case 'metric_card': {
              const parts = stripHtmlToPlain(el.content).split('\n');
              const big = parts[0] || '';
              const sub = parts.slice(1).join('\n');
              extra = `background:${escapeHtml(el.fillColor || palette.surface)};${border || `border:1px solid ${palette.border};`}border-radius:${el.borderRadius ?? 14}px;${shadow}padding:20px;display:flex;flex-direction:column;justify-content:center;gap:8px;text-align:${el.align};`;
              inner = `<div style="font-size:${el.fontSize}px;font-weight:700;color:${escapeHtml(el.textColor || accent)};line-height:1.05;">${escapeHtml(big)}</div><div style="font-size:15px;color:${escapeHtml(palette.muted)};line-height:1.35;">${escapeHtml(sub)}</div>`;
              break;
            }
            case 'pill_badge':
              extra = `background:${escapeHtml(el.fillColor || accent)};color:${escapeHtml(el.textColor || '#FFFFFF')};border-radius:999px;font-size:${el.fontSize}px;font-weight:700;letter-spacing:0.04em;display:flex;align-items:center;justify-content:center;padding:0 14px;${shadow}`;
              inner = escapeHtml(stripHtmlToPlain(el.content));
              break;
            case 'circle':
              extra = `background:${escapeHtml(el.fillColor || accent)};color:${escapeHtml(el.textColor || '#FFFFFF')};border-radius:50%;${border}${shadow}display:flex;align-items:center;justify-content:center;font-size:${el.fontSize}px;font-weight:${el.bold ? 700 : 500};`;
              inner = escapeHtml(stripHtmlToPlain(el.content));
              break;
            case 'arrow':
            case 'line': {
              const col = escapeHtml(el.strokeColor || el.fillColor || accent);
              const sw = el.strokeWidth ?? 3;
              const cy = el.h / 2;
              inner = `<svg viewBox="0 0 ${el.w} ${el.h}" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg"><line x1="2" y1="${cy}" x2="${el.kind === 'arrow' ? Math.max(10, el.w - 14) : el.w - 2}" y2="${cy}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/>${el.kind === 'arrow' ? `<polyline points="${Math.max(4, el.w - 16)},${Math.max(2, cy - 10)} ${el.w - 2},${cy} ${Math.max(4, el.w - 16)},${Math.min(el.h - 2, cy + 10)}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>` : ''}</svg>`;
              break;
            }
            case 'table': {
              const rows = el.tableRows ?? [];
              extra = `border-radius:${el.borderRadius ?? 10}px;overflow:hidden;border:1px solid ${palette.border};background:${palette.bg};${shadow}`;
              inner = `<table style="width:100%;height:100%;border-collapse:collapse;font-size:${el.fontSize || 14}px;color:${escapeHtml(color)};">${rows
                .map(
                  (row, rIdx) =>
                    `<tr style="background:${rIdx === 0 ? palette.surface : 'transparent'};">${row
                      .map((cell) =>
                        rIdx === 0
                          ? `<th style="border:1px solid ${palette.border};padding:8px 10px;text-align:left;font-weight:600;">${escapeHtml(cell)}</th>`
                          : `<td style="border:1px solid ${palette.border};padding:8px 10px;">${escapeHtml(cell)}</td>`,
                      )
                      .join('')}</tr>`,
                )
                .join('')}</table>`;
              break;
            }
            case 'chart':
              extra = `background:${escapeHtml(el.fillColor || palette.surface)};border:1px solid ${palette.border};border-radius:${el.borderRadius ?? 12}px;${shadow}overflow:hidden;`;
              inner = renderExportChartSvg(el, accent, palette.ink, palette.muted, palette.border);
              break;
            case 'image':
              extra = `border-radius:${el.borderRadius ?? 10}px;overflow:hidden;${shadow}${border}`;
              inner = el.imageUrl
                ? `<img src="${escapeHtml(el.imageUrl)}" alt="${escapeHtml(el.content || 'Slide image')}" style="width:100%;height:100%;object-fit:cover;display:block;"/>`
                : `<div style="width:100%;height:100%;background:${palette.surface};display:flex;align-items:center;justify-content:center;color:${palette.muted};font-size:14px;">${escapeHtml(el.content || 'Image')}</div>`;
              break;
            case 'code':
              extra = `background:#1A1B22;color:#E8ECF5;border-radius:${el.borderRadius ?? 12}px;border:1px solid #303240;${shadow}overflow:hidden;display:flex;flex-direction:column;`;
              inner = `<div style="height:28px;padding:0 12px;display:flex;align-items:center;gap:6px;background:#232530;border-bottom:1px solid #303240;"><span style="width:9px;height:9px;border-radius:50%;background:#EF4444;"></span><span style="width:9px;height:9px;border-radius:50%;background:#F59E0B;"></span><span style="width:9px;height:9px;border-radius:50%;background:#22C55E;"></span><span style="margin-left:auto;font-size:11px;color:#94A3B8;font-family:monospace;">${escapeHtml(el.codeLang || 'code')}</span></div><pre style="margin:0;padding:14px;font-family:'JetBrains Mono',ui-monospace,monospace;font-size:${el.fontSize || 14}px;line-height:1.5;overflow:auto;flex:1;">${escapeHtml(el.content)}</pre>`;
              break;
            case 'icon':
              extra = `background:${escapeHtml(el.fillColor || palette.surface)};color:${escapeHtml(el.textColor || accent)};border-radius:${el.borderRadius ?? 18}px;${shadow}display:flex;align-items:center;justify-content:center;font-weight:700;font-size:${Math.max(14, Math.round(el.w * 0.22))}px;`;
              inner = escapeHtml(el.iconName || '★');
              break;
          }

          return `<div class="sw-exp-el"${buildAttr} style="${baseStyle}${extra}">${inner}</div>`;
        })
        .join('\n');

      return `<section class="sw-exp-slide" data-index="${sIdx}" data-notes="${escapeHtml(slide.speakerNotes || '')}" style="${bgStyle}">
        ${elementsHtml}
        <div class="sw-exp-num" style="color:${palette.muted};">${sIdx + 1} / ${deck.slides.length}</div>
      </section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} — Boredroom Slideways</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #0B0B0D; color: #F5F5F7; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; overflow: hidden; }
  #viewport { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; }
  #stage-wrap { position: relative; width: ${STAGE_WIDTH}px; height: ${STAGE_HEIGHT}px; transform-origin: center center; overflow: hidden; border-radius: 6px; box-shadow: 0 28px 90px rgba(0,0,0,0.65); }
  .sw-exp-slide { position: absolute; inset: 0; width: ${STAGE_WIDTH}px; height: ${STAGE_HEIGHT}px; display: none; }
  .sw-exp-slide.active { display: block; animation: trans-${deck.transition} 320ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
  .sw-exp-el[data-build] { transition: opacity 260ms ease, transform 260ms ease; }
  .sw-exp-el.build-hidden { opacity: 0 !important; transform: translateY(10px) scale(0.98) !important; pointer-events: none; }
  .sw-exp-num { position: absolute; right: 20px; bottom: 14px; font-size: 12px; font-variant-numeric: tabular-nums; opacity: 0.7; }
  @keyframes trans-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes trans-slide { from { opacity: 0; transform: translateX(48px); } to { opacity: 1; transform: translateX(0); } }
  @keyframes trans-zoom { from { opacity: 0; transform: scale(0.93); } to { opacity: 1; transform: scale(1); } }
  @keyframes trans-dramatic_spin { from { opacity: 0; transform: rotate(-6deg) scale(0.88); } to { opacity: 1; transform: rotate(0) scale(1); } }
  #hud { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 999px; background: rgba(24,24,27,0.86); backdrop-filter: blur(14px); border: 1px solid rgba(255,255,255,0.12); font-size: 12.5px; z-index: 20; }
  #hud button { background: transparent; color: #F5F5F7; border: none; padding: 5px 9px; border-radius: 999px; cursor: pointer; font-size: 12px; }
  #hud button:hover, #hud button.on { background: rgba(255,255,255,0.16); }
  #progress { position: fixed; left: 0; bottom: 0; height: 3px; background: #D97706; transition: width 220ms ease; z-index: 25; }
  #notes { position: fixed; left: 50%; bottom: 68px; transform: translateX(-50%); width: min(680px, calc(100vw - 32px)); padding: 14px 18px; border-radius: 12px; background: rgba(24,24,27,0.92); border: 1px solid rgba(255,255,255,0.14); font-size: 14px; line-height: 1.5; display: none; z-index: 22; }
  #notes.open { display: block; }
  #curtain { position: fixed; inset: 0; z-index: 30; display: none; }
  #laser { position: fixed; inset: 0; pointer-events: none; z-index: 28; }
  @media print {
    html, body { overflow: visible; height: auto; background: #fff; }
    #hud, #progress, #notes, #curtain, #laser { display: none !important; }
    #viewport { position: static; display: block; }
    #stage-wrap { width: auto; height: auto; transform: none !important; box-shadow: none; overflow: visible; }
    .sw-exp-slide { position: relative; display: block !important; page-break-after: always; margin: 0 auto 12px; }
    .sw-exp-el.build-hidden { opacity: 1 !important; transform: none !important; }
  }
</style>
</head>
<body>
<div id="viewport"><div id="stage-wrap">${slidesHtml}</div></div>
<canvas id="laser"></canvas>
<div id="curtain"></div>
<div id="notes"><div style="font-size:11px;text-transform:uppercase;letter-spacing:0.06em;opacity:0.6;margin-bottom:6px;">Speaker Notes · <span id="timer">00:00</span></div><div id="notes-body"></div></div>
<div id="hud">
  <button id="prev">← Prev</button>
  <span id="counter" style="font-variant-numeric:tabular-nums;padding:0 6px;">1 / ${deck.slides.length}</span>
  <button id="next">Next →</button>
  <button id="btn-laser" title="Laser (L)">Laser (L)</button>
  <button id="btn-notes" title="Notes (N)">Notes (N)</button>
</div>
<div id="progress"></div>
<script>
(function(){
  const slides = Array.from(document.querySelectorAll('.sw-exp-slide'));
  const wrap = document.getElementById('stage-wrap');
  const counter = document.getElementById('counter');
  const progress = document.getElementById('progress');
  const notesBox = document.getElementById('notes');
  const notesBody = document.getElementById('notes-body');
  const timerEl = document.getElementById('timer');
  const curtain = document.getElementById('curtain');
  const canvas = document.getElementById('laser');
  const ctx = canvas.getContext('2d');
  let idx = 0, step = 0, laserOn = false, sec = 0, curtainMode = '';
  const trail = [];

  function maxBuild(s){
    return Array.from(s.querySelectorAll('[data-build]')).reduce((m, el) => Math.max(m, Number(el.dataset.build)||0), 0);
  }
  function fit(){
    const s = Math.min(window.innerWidth / ${STAGE_WIDTH}, window.innerHeight / ${STAGE_HEIGHT});
    wrap.style.transform = 'scale(' + s + ')';
    canvas.width = window.innerWidth; canvas.height = window.innerHeight;
  }
  function render(){
    slides.forEach((s, i) => {
      s.classList.toggle('active', i === idx);
      if (i === idx) {
        s.querySelectorAll('[data-build]').forEach((el) => {
          el.classList.toggle('build-hidden', (Number(el.dataset.build)||0) > step);
        });
      }
    });
    counter.textContent = (idx + 1) + ' / ' + slides.length;
    progress.style.width = (((idx + 1) / Math.max(1, slides.length)) * 100) + '%';
    notesBody.textContent = slides[idx]?.dataset.notes || 'No speaker notes for this slide.';
  }
  function next(){
    const mb = maxBuild(slides[idx]);
    if (step < mb) { step++; render(); return; }
    if (idx < slides.length - 1) { idx++; step = 0; render(); }
  }
  function prev(){
    if (step > 0) { step--; render(); return; }
    if (idx > 0) { idx--; step = maxBuild(slides[idx]); render(); }
  }
  document.getElementById('next').onclick = next;
  document.getElementById('prev').onclick = prev;
  document.getElementById('btn-notes').onclick = () => { notesBox.classList.toggle('open'); };
  document.getElementById('btn-laser').onclick = (e) => { laserOn = !laserOn; e.target.classList.toggle('on', laserOn); };
  window.addEventListener('resize', fit);
  window.addEventListener('pointermove', (e) => { if (laserOn) trail.push({ x: e.clientX, y: e.clientY, t: performance.now() }); });
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (['arrowright',' ','enter','pagedown'].includes(k)) { e.preventDefault(); next(); }
    else if (['arrowleft','backspace','pageup'].includes(k)) { e.preventDefault(); prev(); }
    else if (k === 'home') { idx = 0; step = 0; render(); }
    else if (k === 'end') { idx = slides.length - 1; step = 0; render(); }
    else if (k === 'n') { notesBox.classList.toggle('open'); }
    else if (k === 'l') { laserOn = !laserOn; document.getElementById('btn-laser').classList.toggle('on', laserOn); }
    else if (k === 'b') { curtainMode = curtainMode === 'black' ? '' : 'black'; curtain.style.background = '#000'; curtain.style.display = curtainMode ? 'block' : 'none'; }
    else if (k === 'w') { curtainMode = curtainMode === 'white' ? '' : 'white'; curtain.style.background = '#fff'; curtain.style.display = curtainMode ? 'block' : 'none'; }
    else if (k === 'escape') { curtainMode = ''; curtain.style.display = 'none'; }
  });
  setInterval(() => {
    sec++;
    timerEl.textContent = String(Math.floor(sec/60)).padStart(2,'0') + ':' + String(sec%60).padStart(2,'0');
  }, 1000);
  function drawLaser(){
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const now = performance.now();
    while (trail.length && now - trail[0].t > 260) trail.shift();
    if (laserOn && trail.length > 0) {
      for (let i = 1; i < trail.length; i++) {
        const a = Math.max(0, 1 - (now - trail[i].t) / 260);
        ctx.strokeStyle = 'rgba(239,68,68,' + (a * 0.7).toFixed(2) + ')';
        ctx.lineWidth = 4 * a;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(trail[i-1].x, trail[i-1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
      }
      const head = trail[trail.length - 1];
      ctx.beginPath(); ctx.arc(head.x, head.y, 12, 0, Math.PI*2); ctx.fillStyle = 'rgba(239,68,68,0.28)'; ctx.fill();
      ctx.beginPath(); ctx.arc(head.x, head.y, 5, 0, Math.PI*2); ctx.fillStyle = '#EF4444'; ctx.fill();
    }
    requestAnimationFrame(drawLaser);
  }
  fit(); render(); drawLaser();
})();
</script>
</body>
</html>`;
}
