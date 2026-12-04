import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import type {
  CellmateWorkbook,
  SlideDeck,
  SlideElement,
  SlideThemeId,
  TypoDoc,
} from '@/core/models';
import { colIndexToLetter, parseA1 } from '@/engines/formulas/types';

// ---------------------------------------------------------------------------
// Shared WinAnsi Sanitization, Color & Text Wrapping Helpers
// ---------------------------------------------------------------------------

const UNICODE_REPLACEMENTS: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u2013': '-',
  '\u2014': '--',
  '\u2026': '...',
  '\u2022': '*',
  '\u00B7': '-',
  '\u2192': '->',
  '\u2190': '<-',
  '\u2194': '<->',
  '\u21D2': '=>',
  '\u2713': '[x]',
  '\u2714': '[x]',
  '\u2611': '[x]',
  '\u2610': '[ ]',
  '\u2605': '*',
  '\u2606': '*',
  '\u2265': '>=',
  '\u2264': '<=',
  '\u2260': '!=',
  '\u00D7': 'x',
  '\u00A0': ' ',
  '\u200B': '',
  '\t': '    ',
};

/**
 * Guarantees every character is safely encodable by pdf-lib's Standard Type 1
 * WinAnsi fonts without ever throwing an encoding exception.
 */
export function sanitizeWinAnsi(input: string): string {
  let out = '';
  for (const ch of input) {
    const mapped = UNICODE_REPLACEMENTS[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code === 10 || code === 13 || (code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      out += ch;
    } else if (code > 255) {
      out += ' ';
    }
  }
  return out;
}

export function hexToRgb(hex: string | undefined, fallback: [number, number, number] = [29, 29, 31]): RGB {
  if (!hex) return rgb(fallback[0] / 255, fallback[1] / 255, fallback[2] / 255);
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = Number.parseInt(cleaned[0] + cleaned[0], 16);
    const g = Number.parseInt(cleaned[1] + cleaned[1], 16);
    const b = Number.parseInt(cleaned[2] + cleaned[2], 16);
    return rgb(r / 255, g / 255, b / 255);
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    return rgb(r / 255, g / 255, b / 255);
  }
  return rgb(fallback[0] / 255, fallback[1] / 255, fallback[2] / 255);
}

export function wrapTextLines(
  rawText: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const safe = sanitizeWinAnsi(rawText);
  const paragraphs = safe.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para.trim() === '') {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Break overly long words if necessary
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

function truncateText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string {
  const safe = sanitizeWinAnsi(text);
  if (font.widthOfTextAtSize(safe, fontSize) <= maxWidth) return safe;
  let out = safe;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}...`, fontSize) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out.length < safe.length ? `${out}...` : out;
}

// ---------------------------------------------------------------------------
// 1. Typo Document -> Styled Multi-Page PDF
// ---------------------------------------------------------------------------

interface TipTapNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: TipTapNode[];
  marks?: { type?: string; attrs?: Record<string, unknown> }[];
}

function extractNodePlainText(node: TipTapNode | undefined): string {
  if (!node) return '';
  if (typeof node.text === 'string') return node.text;
  if (node.type === 'hardBreak') return '\n';
  if (!Array.isArray(node.content)) return '';
  return node.content.map(extractNodePlainText).join('');
}

export async function generateTypoPdf(doc: TypoDoc): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(sanitizeWinAnsi(doc.title || 'Untitled document'));
  pdf.setCreator('Boredroom Typo');
  pdf.setProducer('Boredroom 2.0 PDF Engine');

  const regularFont =
    doc.fontFamily === 'serif'
      ? await pdf.embedFont(StandardFonts.TimesRoman)
      : doc.fontFamily === 'mono'
        ? await pdf.embedFont(StandardFonts.Courier)
        : await pdf.embedFont(StandardFonts.Helvetica);

  const boldFont =
    doc.fontFamily === 'serif'
      ? await pdf.embedFont(StandardFonts.TimesRomanBold)
      : doc.fontFamily === 'mono'
        ? await pdf.embedFont(StandardFonts.CourierBold)
        : await pdf.embedFont(StandardFonts.HelveticaBold);

  const italicFont =
    doc.fontFamily === 'serif'
      ? await pdf.embedFont(StandardFonts.TimesRomanItalic)
      : doc.fontFamily === 'mono'
        ? await pdf.embedFont(StandardFonts.CourierOblique)
        : await pdf.embedFont(StandardFonts.HelveticaOblique);

  const monoFont = await pdf.embedFont(StandardFonts.Courier);
  const uiSans = await pdf.embedFont(StandardFonts.Helvetica);

  const pageW = 612;
  const pageH = 792;
  const marginX = 56;
  const topY = pageH - 58;
  const bottomY = 58;
  const contentW = pageW - marginX * 2;

  const pages: PDFPage[] = [];
  let page = pdf.addPage([pageW, pageH]);
  pages.push(page);
  let y = topY;

  const ink = rgb(29 / 255, 29 / 255, 31 / 255);
  const muted = rgb(92 / 255, 91 / 255, 87 / 255);
  const borderCol = rgb(225 / 255, 224 / 255, 220 / 255);
  const accent = rgb(0 / 255, 113 / 255, 227 / 255);

  const ensureSpace = (needed: number) => {
    if (y - needed < bottomY) {
      page = pdf.addPage([pageW, pageH]);
      pages.push(page);
      y = topY - 14;
    }
  };

  // Document title & subtitle banner
  const titleLines = wrapTextLines(doc.title || 'Untitled document', boldFont, 22, contentW);
  for (const line of titleLines) {
    page.drawText(line, { x: marginX, y: y - 22, size: 22, font: boldFont, color: ink });
    y -= 28;
  }
  if (doc.subtitle?.trim()) {
    const subLines = wrapTextLines(doc.subtitle, regularFont, 12, contentW);
    for (const line of subLines) {
      page.drawText(line, { x: marginX, y: y - 12, size: 12, font: regularFont, color: muted });
      y -= 17;
    }
  }
  y -= 6;
  page.drawLine({
    start: { x: marginX, y },
    end: { x: marginX + contentW, y },
    thickness: 0.75,
    color: borderCol,
  });
  y -= 18;

  const renderBlock = (node: TipTapNode, indent = 0): void => {
    const type = node.type ?? 'paragraph';
    const x = marginX + indent;
    const w = Math.max(120, contentW - indent);

    switch (type) {
      case 'heading': {
        const level = Number(node.attrs?.level ?? 2);
        const size = level === 1 ? 18 : level === 2 ? 14.5 : 12.5;
        const lead = size + 6;
        const text = extractNodePlainText(node).trim();
        if (!text) break;
        const lines = wrapTextLines(text, boldFont, size, w);
        ensureSpace(lines.length * lead + 12);
        y -= 6;
        for (const line of lines) {
          page.drawText(line, { x, y: y - size, size, font: boldFont, color: ink });
          y -= lead;
        }
        y -= 4;
        break;
      }

      case 'paragraph': {
        const text = extractNodePlainText(node);
        if (!text.trim()) {
          y -= 8;
          break;
        }
        const hasOnlyItalic =
          Array.isArray(node.content) &&
          node.content.length > 0 &&
          node.content.every((c) => c.marks?.some((m) => m.type === 'italic'));
        const hasOnlyBold =
          Array.isArray(node.content) &&
          node.content.length > 0 &&
          node.content.every((c) => c.marks?.some((m) => m.type === 'bold'));
        const font = hasOnlyBold ? boldFont : hasOnlyItalic ? italicFont : regularFont;
        const lines = wrapTextLines(text, font, 10.5, w);
        for (const line of lines) {
          ensureSpace(16);
          page.drawText(line, { x, y: y - 10.5, size: 10.5, font, color: ink });
          y -= 15.5;
        }
        y -= 5;
        break;
      }

      case 'bulletList':
      case 'orderedList': {
        const items = node.content ?? [];
        items.forEach((item, idx) => {
          const text = extractNodePlainText(item).trim();
          const marker = type === 'orderedList' ? `${idx + 1}.` : '-';
          const lines = wrapTextLines(text, regularFont, 10.5, w - 18);
          ensureSpace(lines.length * 15 + 4);
          page.drawText(marker, { x, y: y - 10.5, size: 10.5, font: boldFont, color: muted });
          for (const line of lines) {
            page.drawText(line, { x: x + 16, y: y - 10.5, size: 10.5, font: regularFont, color: ink });
            y -= 15;
          }
          y -= 2;
        });
        y -= 4;
        break;
      }

      case 'taskList': {
        const items = node.content ?? [];
        for (const item of items) {
          const checked = Boolean(item.attrs?.checked);
          const text = extractNodePlainText(item).trim();
          const lines = wrapTextLines(text, regularFont, 10.5, w - 20);
          ensureSpace(lines.length * 15 + 4);
          // Draw checkbox square
          page.drawRectangle({
            x,
            y: y - 11,
            width: 9,
            height: 9,
            borderWidth: 1,
            borderColor: checked ? accent : muted,
            color: checked ? accent : rgb(1, 1, 1),
          });
          if (checked) {
            page.drawText('x', { x: x + 2.2, y: y - 9.5, size: 7.5, font: boldFont, color: rgb(1, 1, 1) });
          }
          for (const line of lines) {
            page.drawText(line, {
              x: x + 16,
              y: y - 10.5,
              size: 10.5,
              font: regularFont,
              color: checked ? muted : ink,
            });
            y -= 15;
          }
          y -= 2;
        }
        y -= 4;
        break;
      }

      case 'blockquote':
      case 'callout': {
        const text = extractNodePlainText(node).trim();
        const isCallout = type === 'callout';
        const lines = wrapTextLines(text, isCallout ? regularFont : italicFont, 10.5, w - 24);
        const boxH = lines.length * 15 + 16;
        ensureSpace(boxH + 8);
        if (isCallout) {
          page.drawRectangle({
            x,
            y: y - boxH,
            width: w,
            height: boxH,
            color: rgb(245 / 255, 247 / 255, 250 / 255),
            borderColor: borderCol,
            borderWidth: 0.6,
          });
        }
        page.drawRectangle({
          x,
          y: y - boxH,
          width: 3,
          height: boxH,
          color: isCallout ? accent : muted,
        });
        let cy = y - 9;
        for (const line of lines) {
          page.drawText(line, {
            x: x + 12,
            y: cy - 10.5,
            size: 10.5,
            font: isCallout ? regularFont : italicFont,
            color: isCallout ? ink : muted,
          });
          cy -= 15;
        }
        y -= boxH + 8;
        break;
      }

      case 'codeBlock': {
        const text = extractNodePlainText(node);
        const rawLines = sanitizeWinAnsi(text).split(/\r?\n/);
        const wrapped: string[] = [];
        for (const rl of rawLines) {
          wrapped.push(...wrapTextLines(rl, monoFont, 9, w - 20));
        }
        const boxH = Math.max(24, wrapped.length * 13 + 14);
        ensureSpace(boxH + 8);
        page.drawRectangle({
          x,
          y: y - boxH,
          width: w,
          height: boxH,
          color: rgb(246 / 255, 246 / 255, 244 / 255),
          borderColor: borderCol,
          borderWidth: 0.75,
        });
        let cy = y - 8;
        for (const line of wrapped) {
          page.drawText(line, { x: x + 10, y: cy - 9, size: 9, font: monoFont, color: ink });
          cy -= 13;
        }
        y -= boxH + 8;
        break;
      }

      case 'horizontalRule': {
        ensureSpace(16);
        y -= 6;
        page.drawLine({
          start: { x, y },
          end: { x: x + w, y },
          thickness: 0.75,
          color: borderCol,
        });
        y -= 10;
        break;
      }

      case 'table': {
        const rows = node.content ?? [];
        if (rows.length === 0) break;
        const colCount = Math.max(1, ...rows.map((r) => r.content?.length ?? 0));
        const colW = w / colCount;
        const rowH = 22;

        rows.forEach((row, rIdx) => {
          ensureSpace(rowH + 4);
          const cells = row.content ?? [];
          const isHeader = rIdx === 0 || cells.some((c) => c.type === 'tableHeader');
          for (let cIdx = 0; cIdx < colCount; cIdx++) {
            const cell = cells[cIdx];
            const cellText = truncateText(
              extractNodePlainText(cell).trim(),
              isHeader ? boldFont : regularFont,
              9.5,
              colW - 10,
            );
            const cx = x + cIdx * colW;
            page.drawRectangle({
              x: cx,
              y: y - rowH,
              width: colW,
              height: rowH,
              color: isHeader
                ? rgb(244 / 255, 245 / 255, 247 / 255)
                : rIdx % 2 === 0
                  ? rgb(251 / 255, 251 / 255, 250 / 255)
                  : rgb(1, 1, 1),
              borderColor: borderCol,
              borderWidth: 0.6,
            });
            page.drawText(cellText, {
              x: cx + 5,
              y: y - 14.5,
              size: 9.5,
              font: isHeader ? boldFont : regularFont,
              color: ink,
            });
          }
          y -= rowH;
        });
        y -= 10;
        break;
      }

      default: {
        if (Array.isArray(node.content)) {
          for (const child of node.content) renderBlock(child, indent);
        }
      }
    }
  };

  const root = doc.content as TipTapNode | undefined;
  const blocks = Array.isArray(root?.content) ? root.content : [];
  if (blocks.length === 0) {
    page.drawText('(Empty document)', { x: marginX, y: y - 11, size: 11, font: italicFont, color: muted });
  } else {
    for (const block of blocks) {
      renderBlock(block);
    }
  }

  // Running headers (pages 2+) and footers on every page
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    if (idx > 0) {
      p.drawText(truncateText(doc.title || 'Untitled document', uiSans, 8.5, contentW), {
        x: marginX,
        y: pageH - 36,
        size: 8.5,
        font: uiSans,
        color: muted,
      });
    }
    p.drawLine({
      start: { x: marginX, y: 42 },
      end: { x: pageW - marginX, y: 42 },
      thickness: 0.5,
      color: borderCol,
    });
    p.drawText('Boredroom Typo', {
      x: marginX,
      y: 28,
      size: 8,
      font: uiSans,
      color: muted,
    });
    const pageLabel = `Page ${idx + 1} of ${totalPages}`;
    const labelW = uiSans.widthOfTextAtSize(pageLabel, 8);
    p.drawText(pageLabel, {
      x: pageW - marginX - labelW,
      y: 28,
      size: 8,
      font: uiSans,
      color: muted,
    });
  });

  return pdf.save();
}

// ---------------------------------------------------------------------------
// 2. Cellmate Workbook -> Landscape Paginated Styled Grid PDF
// ---------------------------------------------------------------------------

export async function generateCellmatePdf(
  workbook: CellmateWorkbook,
  evaluatedValues: Map<string, string>,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(sanitizeWinAnsi(workbook.title || 'Untitled spreadsheet'));
  pdf.setCreator('Boredroom Cellmate');
  pdf.setProducer('Boredroom 2.0 PDF Engine');

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);

  const pageW = 792; // US Letter Landscape
  const pageH = 612;
  const marginX = 36;
  const topY = pageH - 42;
  const bottomY = 44;
  const usableW = pageW - marginX * 2;
  const rowH = 20;
  const maxColsPerPage = 9;

  const ink = rgb(29 / 255, 29 / 255, 31 / 255);
  const muted = rgb(100 / 255, 100 / 255, 96 / 255);
  const gridBorder = rgb(218 / 255, 218 / 255, 214 / 255);
  const headerBg = rgb(242 / 255, 244 / 255, 247 / 255);
  const zebraBg = rgb(250 / 255, 250 / 255, 249 / 255);
  const accent = rgb(29 / 255, 154 / 255, 108 / 255);

  const pages: { page: PDFPage; sheetName: string }[] = [];

  for (let sIdx = 0; sIdx < workbook.sheets.length; sIdx++) {
    const sheet = workbook.sheets[sIdx];
    const isActive = sIdx === workbook.activeSheet;

    let maxRow = 0;
    let maxCol = 0;
    for (const key of Object.keys(sheet.cells)) {
      const addr = parseA1(key);
      if (!addr) continue;
      if (addr.row > maxRow) maxRow = addr.row;
      if (addr.col > maxCol) maxCol = addr.col;
    }

    const totalRows = Math.max(1, maxRow + 1);
    const totalCols = Math.max(1, maxCol + 1);
    const rowsPerPage = Math.max(1, Math.floor((topY - 46 - bottomY) / rowH));

    for (let colStart = 0; colStart < totalCols; colStart += maxColsPerPage) {
      const colEnd = Math.min(totalCols - 1, colStart + maxColsPerPage - 1);
      const bandCols = colEnd - colStart + 1;
      const rowNumW = 28;
      const colW = (usableW - rowNumW) / bandCols;

      for (let rowStart = 0; rowStart < totalRows; rowStart += rowsPerPage) {
        const rowEnd = Math.min(totalRows - 1, rowStart + rowsPerPage - 1);
        const p = pdf.addPage([pageW, pageH]);
        pages.push({ page: p, sheetName: sheet.name });

        // Title bar
        p.drawRectangle({ x: marginX, y: topY - 4, width: 4, height: 14, color: accent });
        p.drawText(
          truncateText(`${workbook.title || 'Spreadsheet'}  /  ${sheet.name}`, bold, 12, usableW - 120),
          { x: marginX + 10, y: topY - 1, size: 12, font: bold, color: ink },
        );

        let y = topY - 22;

        // Column letter header row (A, B, C...)
        p.drawRectangle({
          x: marginX,
          y: y - rowH,
          width: rowNumW,
          height: rowH,
          color: headerBg,
          borderColor: gridBorder,
          borderWidth: 0.6,
        });
        for (let c = colStart; c <= colEnd; c++) {
          const cx = marginX + rowNumW + (c - colStart) * colW;
          p.drawRectangle({
            x: cx,
            y: y - rowH,
            width: colW,
            height: rowH,
            color: headerBg,
            borderColor: gridBorder,
            borderWidth: 0.6,
          });
          const colLabel = colIndexToLetter(c);
          const lw = bold.widthOfTextAtSize(colLabel, 8.5);
          p.drawText(colLabel, {
            x: cx + (colW - lw) / 2,
            y: y - 13,
            size: 8.5,
            font: bold,
            color: muted,
          });
        }
        y -= rowH;

        // Data rows
        for (let r = rowStart; r <= rowEnd; r++) {
          // Row number gutter
          p.drawRectangle({
            x: marginX,
            y: y - rowH,
            width: rowNumW,
            height: rowH,
            color: headerBg,
            borderColor: gridBorder,
            borderWidth: 0.5,
          });
          const rn = String(r + 1);
          const rnw = regular.widthOfTextAtSize(rn, 8);
          p.drawText(rn, {
            x: marginX + (rowNumW - rnw) / 2,
            y: y - 13,
            size: 8,
            font: regular,
            color: muted,
          });

          for (let c = colStart; c <= colEnd; c++) {
            const cellId = `${colIndexToLetter(c)}${r + 1}`;
            const cellData = sheet.cells[cellId];
            const style = cellData?.style;
            const cx = marginX + rowNumW + (c - colStart) * colW;

            const fillColor = style?.bgColor
              ? hexToRgb(style.bgColor)
              : r === 0
                ? rgb(247 / 255, 247 / 255, 245 / 255)
                : r % 2 === 1
                  ? rgb(1, 1, 1)
                  : zebraBg;

            p.drawRectangle({
              x: cx,
              y: y - rowH,
              width: colW,
              height: rowH,
              color: fillColor,
              borderColor: gridBorder,
              borderWidth: 0.5,
            });

            const evaluated =
              evaluatedValues.get(`${sheet.name}!${cellId}`) ??
              (isActive ? evaluatedValues.get(cellId) : undefined) ??
              cellData?.raw ??
              '';

            if (evaluated) {
              const cellFont = style?.bold ? bold : style?.italic ? italic : regular;
              const fontSize = Math.min(10, Math.max(7.5, (style?.fontSize ?? 12) * 0.72));
              const display = truncateText(evaluated, cellFont, fontSize, colW - 8);
              const textColor = style?.textColor ? hexToRgb(style.textColor) : ink;
              const looksNumeric = /^-?[$€£]?[\d,.]+%?$/.test(display.trim());
              const align = style?.align ?? (looksNumeric ? 'right' : 'left');
              const tw = cellFont.widthOfTextAtSize(display, fontSize);
              const tx =
                align === 'right'
                  ? cx + colW - tw - 4
                  : align === 'center'
                    ? cx + (colW - tw) / 2
                    : cx + 4;
              p.drawText(display, {
                x: Math.max(cx + 3, tx),
                y: y - 13.5,
                size: fontSize,
                font: cellFont,
                color: textColor,
              });
            }
          }
          y -= rowH;
        }
      }
    }
  }

  if (pages.length === 0) {
    const p = pdf.addPage([pageW, pageH]);
    pages.push({ page: p, sheetName: 'Sheet1' });
  }

  pages.forEach(({ page, sheetName }, idx) => {
    page.drawText(`Boredroom Cellmate  |  ${sanitizeWinAnsi(sheetName)}`, {
      x: marginX,
      y: 22,
      size: 8,
      font: regular,
      color: muted,
    });
    const label = `Page ${idx + 1} of ${pages.length}`;
    const lw = regular.widthOfTextAtSize(label, 8);
    page.drawText(label, {
      x: pageW - marginX - lw,
      y: 22,
      size: 8,
      font: regular,
      color: muted,
    });
  });

  return pdf.save();
}

// ---------------------------------------------------------------------------
// 3. Slideways Deck -> Exact 16:9 Vector Slide PDF
// ---------------------------------------------------------------------------

interface SlideThemePalette {
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  border: string;
}

const SLIDE_THEMES: Record<SlideThemeId, SlideThemePalette> = {
  minimal_light: {
    bg: '#FFFFFF',
    surface: '#F6F6F4',
    ink: '#1D1D1F',
    muted: '#5C5B57',
    accent: '#0071E3',
    border: '#E5E5E0',
  },
  obsidian_dark: {
    bg: '#161618',
    surface: '#222226',
    ink: '#F5F5F4',
    muted: '#A1A1AA',
    accent: '#3B8BF7',
    border: '#34343B',
  },
  warm_editorial: {
    bg: '#FAF7F2',
    surface: '#F2ECE1',
    ink: '#26211C',
    muted: '#6E6459',
    accent: '#C97A00',
    border: '#E5DDD0',
  },
  sage_studio: {
    bg: '#F4F8F5',
    surface: '#E6F0EA',
    ink: '#172821',
    muted: '#4B6358',
    accent: '#1D9A6C',
    border: '#D1E2D8',
  },
  midnight_keynote: {
    bg: '#0F172A',
    surface: '#1E293B',
    ink: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#F59E0B',
    border: '#334155',
  },
};

export interface SlidewaysPdfOptions {
  includeSpeakerNotes?: boolean;
}

export async function generateSlidewaysPdf(
  deck: SlideDeck,
  options: SlidewaysPdfOptions = {},
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(sanitizeWinAnsi(deck.title || 'Untitled presentation'));
  pdf.setCreator('Boredroom Slideways');
  pdf.setProducer('Boredroom 2.0 PDF Engine');

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const mono = await pdf.embedFont(StandardFonts.Courier);

  const stageW = 960;
  const stageH = 540;
  const notesH = options.includeSpeakerNotes ? 90 : 0;
  const pageH = stageH + notesH;
  const palette = SLIDE_THEMES[deck.theme] ?? SLIDE_THEMES.minimal_light;

  const slides = deck.slides.length > 0 ? deck.slides : [];
  if (slides.length === 0) {
    const p = pdf.addPage([stageW, pageH]);
    p.drawRectangle({ x: 0, y: 0, width: stageW, height: pageH, color: hexToRgb(palette.bg) });
    p.drawText(sanitizeWinAnsi(deck.title || 'Empty Presentation'), {
      x: 60,
      y: stageH / 2 + notesH,
      size: 28,
      font: bold,
      color: hexToRgb(palette.ink),
    });
    return pdf.save();
  }

  for (let sIdx = 0; sIdx < slides.length; sIdx++) {
    const slide = slides[sIdx];
    const page = pdf.addPage([stageW, pageH]);
    const bgHex =
      slide.background?.type === 'solid' && slide.background.value
        ? slide.background.value
        : palette.bg;
    const accentHex = slide.accentOverride || palette.accent;

    // Stage background
    page.drawRectangle({
      x: 0,
      y: notesH,
      width: stageW,
      height: stageH,
      color: hexToRgb(bgHex),
    });

    // Helper mapping 960x540 top-left stage coordinates -> pdf-lib bottom-left
    const toPdfY = (top: number, height: number) => notesH + (stageH - top - height);

    for (const el of slide.elements) {
      await drawSlideElement(pdf, page, el, toPdfY, palette, accentHex, {
        regular,
        bold,
        italic,
        mono,
      });
    }

    // Subtle slide counter in bottom-right of stage
    const numLabel = `${sIdx + 1} / ${slides.length}`;
    const numW = regular.widthOfTextAtSize(numLabel, 10);
    page.drawText(numLabel, {
      x: stageW - numW - 22,
      y: notesH + 14,
      size: 10,
      font: regular,
      color: hexToRgb(palette.muted),
    });

    // Optional speaker notes strip
    if (options.includeSpeakerNotes) {
      page.drawRectangle({
        x: 0,
        y: 0,
        width: stageW,
        height: notesH,
        color: rgb(248 / 255, 248 / 255, 246 / 255),
      });
      page.drawLine({
        start: { x: 0, y: notesH },
        end: { x: stageW, y: notesH },
        thickness: 0.75,
        color: rgb(215 / 255, 215 / 255, 212 / 255),
      });
      page.drawText('SPEAKER NOTES', {
        x: 28,
        y: notesH - 18,
        size: 8,
        font: bold,
        color: rgb(110 / 255, 110 / 255, 106 / 255),
      });
      const noteText = slide.speakerNotes?.trim() || '(No speaker notes for this slide)';
      const noteLines = wrapTextLines(noteText, regular, 10, stageW - 56).slice(0, 4);
      let ny = notesH - 34;
      for (const line of noteLines) {
        page.drawText(line, {
          x: 28,
          y: ny,
          size: 10,
          font: regular,
          color: rgb(50 / 255, 50 / 255, 52 / 255),
        });
        ny -= 14;
      }
    }
  }

  return pdf.save();
}

async function drawSlideElement(
  pdf: PDFDocument,
  page: PDFPage,
  el: SlideElement,
  toPdfY: (top: number, height: number) => number,
  palette: SlideThemePalette,
  accentHex: string,
  fonts: { regular: PDFFont; bold: PDFFont; italic: PDFFont; mono: PDFFont },
): Promise<void> {
  const opacity = Math.min(1, Math.max(0.05, (el.opacity ?? 100) / 100));
  const x = el.x;
  const y = toPdfY(el.y, el.h);
  const w = Math.max(2, el.w);
  const h = Math.max(2, el.h);
  const plain = stripHtmlTags(el.content || '');
  const textCol = hexToRgb(el.textColor || palette.ink);
  const fillCol = el.fillColor ? hexToRgb(el.fillColor) : undefined;
  const strokeCol = el.strokeColor ? hexToRgb(el.strokeColor) : undefined;
  const font = el.bold ? fonts.bold : el.italic ? fonts.italic : fonts.regular;

  switch (el.kind) {
    case 'rounded_card':
    case 'metric_card': {
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: fillCol ?? hexToRgb(palette.surface),
        borderColor: strokeCol ?? hexToRgb(palette.border),
        borderWidth: el.strokeWidth ?? 1,
        opacity,
      });
      if (plain.trim()) {
        const parts = plain.split(/\r?\n/);
        if (el.kind === 'metric_card' && parts.length >= 2) {
          page.drawText(truncateText(parts[0], fonts.bold, Math.min(34, el.fontSize || 28), w - 24), {
            x: x + 16,
            y: y + h - 42,
            size: Math.min(34, el.fontSize || 28),
            font: fonts.bold,
            color: hexToRgb(el.textColor || accentHex),
          });
          const subLines = wrapTextLines(parts.slice(1).join('\n'), fonts.regular, 13, w - 24);
          let sy = y + h - 66;
          for (const sl of subLines) {
            if (sy < y + 10) break;
            page.drawText(sl, { x: x + 16, y: sy, size: 13, font: fonts.regular, color: hexToRgb(palette.muted) });
            sy -= 17;
          }
        } else {
          drawWrappedInBox(page, plain, x + 14, y, w - 28, h, font, el.fontSize || 14, el.align, textCol, opacity);
        }
      }
      break;
    }

    case 'pill_badge': {
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: fillCol ?? hexToRgb(accentHex),
        opacity,
      });
      const size = Math.min(el.fontSize || 12, Math.max(9, h * 0.52));
      const label = truncateText(plain, fonts.bold, size, w - 16);
      const tw = fonts.bold.widthOfTextAtSize(label, size);
      page.drawText(label, {
        x: x + (w - tw) / 2,
        y: y + (h - size) / 2 + 2,
        size,
        font: fonts.bold,
        color: hexToRgb(el.textColor || '#FFFFFF'),
      });
      break;
    }

    case 'circle': {
      page.drawEllipse({
        x: x + w / 2,
        y: y + h / 2,
        xScale: w / 2,
        yScale: h / 2,
        color: fillCol ?? hexToRgb(accentHex),
        borderColor: strokeCol,
        borderWidth: el.strokeWidth ?? 0,
        opacity,
      });
      break;
    }

    case 'line':
    case 'arrow': {
      const start = { x, y: y + h / 2 };
      const end = { x: x + w, y: y + h / 2 };
      const col = strokeCol ?? fillCol ?? hexToRgb(accentHex);
      const thick = el.strokeWidth ?? 2.5;
      page.drawLine({ start, end, thickness: thick, color: col, opacity });
      if (el.kind === 'arrow') {
        const head = Math.min(12, Math.max(6, w * 0.12));
        page.drawLine({ start: end, end: { x: end.x - head, y: end.y + head * 0.6 }, thickness: thick, color: col, opacity });
        page.drawLine({ start: end, end: { x: end.x - head, y: end.y - head * 0.6 }, thickness: thick, color: col, opacity });
      }
      break;
    }

    case 'heading':
    case 'text': {
      if (fillCol) {
        page.drawRectangle({ x, y, width: w, height: h, color: fillCol, opacity });
      }
      const f = el.kind === 'heading' ? fonts.bold : font;
      drawWrappedInBox(page, plain, x + 4, y, w - 8, h, f, el.fontSize || (el.kind === 'heading' ? 32 : 16), el.align, textCol, opacity);
      break;
    }

    case 'bullet_list': {
      const items = plain
        .split(/\r?\n/)
        .map((l) => l.replace(/^\s*[-*•]\s*/, '').trim())
        .filter(Boolean);
      const size = el.fontSize || 16;
      const lead = size * 1.45;
      let cy = y + h - size - 4;
      for (const item of items) {
        if (cy < y) break;
        const lines = wrapTextLines(item, font, size, w - 22);
        page.drawCircle({
          x: x + 6,
          y: cy + size * 0.32,
          size: Math.max(2, size * 0.16),
          color: hexToRgb(accentHex),
          opacity,
        });
        for (const line of lines) {
          if (cy < y) break;
          page.drawText(line, { x: x + 18, y: cy, size, font, color: textCol, opacity });
          cy -= lead;
        }
        cy -= 4;
      }
      break;
    }

    case 'table': {
      const rows = el.tableRows ?? [];
      if (rows.length === 0) break;
      const colCount = Math.max(1, ...rows.map((r) => r.length));
      const colW = w / colCount;
      const rowH = Math.min(34, h / rows.length);
      rows.forEach((row, rIdx) => {
        const ry = y + h - (rIdx + 1) * rowH;
        const isHeader = rIdx === 0;
        for (let cIdx = 0; cIdx < colCount; cIdx++) {
          const cx = x + cIdx * colW;
          page.drawRectangle({
            x: cx,
            y: ry,
            width: colW,
            height: rowH,
            color: isHeader ? hexToRgb(palette.surface) : hexToRgb(palette.bg),
            borderColor: hexToRgb(palette.border),
            borderWidth: 0.75,
          });
          const f = isHeader ? fonts.bold : fonts.regular;
          const txt = truncateText(row[cIdx] ?? '', f, 11, colW - 10);
          page.drawText(txt, { x: cx + 6, y: ry + (rowH - 11) / 2 + 1, size: 11, font: f, color: textCol });
        }
      });
      break;
    }

    case 'chart': {
      drawVectorSlideChart(page, el, x, y, w, h, palette, accentHex, fonts);
      break;
    }

    case 'code': {
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: rgb(26 / 255, 27 / 255, 34 / 255),
        borderColor: rgb(56 / 255, 58 / 255, 70 / 255),
        borderWidth: 1,
      });
      // Window dots
      const dotY = y + h - 14;
      page.drawCircle({ x: x + 14, y: dotY, size: 3.5, color: rgb(239 / 255, 68 / 255, 68 / 255) });
      page.drawCircle({ x: x + 26, y: dotY, size: 3.5, color: rgb(245 / 255, 158 / 255, 11 / 255) });
      page.drawCircle({ x: x + 38, y: dotY, size: 3.5, color: rgb(34 / 255, 197 / 255, 94 / 255) });
      const codeLines = wrapTextLines(plain, fonts.mono, 11, w - 24);
      let cy = y + h - 36;
      for (const line of codeLines) {
        if (cy < y + 8) break;
        page.drawText(line, { x: x + 12, y: cy, size: 11, font: fonts.mono, color: rgb(232 / 255, 236 / 255, 245 / 255) });
        cy -= 15;
      }
      break;
    }

    case 'image': {
      if (el.imageUrl && el.imageUrl.startsWith('data:image/')) {
        try {
          const base64 = el.imageUrl.split(',')[1];
          if (base64) {
            const bytes = decodeBase64Bytes(base64);
            const img = el.imageUrl.includes('image/png')
              ? await pdf.embedPng(bytes)
              : await pdf.embedJpg(bytes);
            page.drawImage(img, { x, y, width: w, height: h, opacity });
            break;
          }
        } catch {
          // Fall back to clean frame below
        }
      }
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: hexToRgb(palette.surface),
        borderColor: hexToRgb(palette.border),
        borderWidth: 1,
      });
      page.drawText(truncateText(plain || 'Image', fonts.regular, 12, w - 16), {
        x: x + 12,
        y: y + h / 2 - 5,
        size: 12,
        font: fonts.regular,
        color: hexToRgb(palette.muted),
      });
      break;
    }

    case 'icon': {
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        color: fillCol ?? hexToRgb(palette.surface),
        borderColor: hexToRgb(accentHex),
        borderWidth: 1.2,
        opacity,
      });
      const label = truncateText(el.iconName || plain || '*', fonts.bold, 11, w - 8);
      const tw = fonts.bold.widthOfTextAtSize(label, 11);
      page.drawText(label, {
        x: x + (w - tw) / 2,
        y: y + (h - 11) / 2 + 1,
        size: 11,
        font: fonts.bold,
        color: hexToRgb(accentHex),
      });
      break;
    }
  }
}

function drawVectorSlideChart(
  page: PDFPage,
  el: SlideElement,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: SlideThemePalette,
  accentHex: string,
  fonts: { regular: PDFFont; bold: PDFFont },
): void {
  const cfg = el.chartConfig;
  page.drawRectangle({
    x,
    y,
    width: w,
    height: h,
    color: hexToRgb(palette.surface),
    borderColor: hexToRgb(palette.border),
    borderWidth: 1,
  });

  if (!cfg || cfg.data.length === 0) return;

  page.drawText(truncateText(cfg.title || 'Chart', fonts.bold, 13, w - 24), {
    x: x + 14,
    y: y + h - 22,
    size: 13,
    font: fonts.bold,
    color: hexToRgb(palette.ink),
  });

  const padL = 24;
  const padR = 18;
  const padT = 36;
  const padB = 28;
  const plotX = x + padL;
  const plotY = y + padB;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);
  const maxVal = Math.max(1, ...cfg.data.map((d) => Math.abs(d.value)));

  // Baseline axis
  page.drawLine({
    start: { x: plotX, y: plotY },
    end: { x: plotX + plotW, y: plotY },
    thickness: 0.75,
    color: hexToRgb(palette.border),
  });

  if (cfg.kind === 'line' || cfg.kind === 'area') {
    const stepX = cfg.data.length > 1 ? plotW / (cfg.data.length - 1) : plotW;
    const pts = cfg.data.map((d, i) => ({
      px: plotX + i * stepX,
      py: plotY + (Math.max(0, d.value) / maxVal) * plotH,
      label: d.label,
    }));
    for (let i = 0; i < pts.length - 1; i++) {
      page.drawLine({
        start: { x: pts[i].px, y: pts[i].py },
        end: { x: pts[i + 1].px, y: pts[i + 1].py },
        thickness: 2.2,
        color: hexToRgb(accentHex),
      });
    }
    for (const pt of pts) {
      page.drawCircle({ x: pt.px, y: pt.py, size: 3.5, color: hexToRgb(accentHex) });
      const lbl = truncateText(pt.label, fonts.regular, 8.5, 48);
      page.drawText(lbl, { x: pt.px - 10, y: plotY - 14, size: 8.5, font: fonts.regular, color: hexToRgb(palette.muted) });
    }
  } else {
    // Bar / Pie fallback -> crisp proportional bar chart
    const slotW = plotW / cfg.data.length;
    const barW = Math.max(8, slotW * 0.58);
    const defaultColors = [accentHex, '#1D9A6C', '#4F46E5', '#D97706', '#BE185D', '#0284C7'];
    cfg.data.forEach((d, idx) => {
      const bh = Math.max(2, (Math.max(0, d.value) / maxVal) * (plotH - 14));
      const bx = plotX + idx * slotW + (slotW - barW) / 2;
      const col = hexToRgb(d.color || defaultColors[idx % defaultColors.length]);
      page.drawRectangle({ x: bx, y: plotY, width: barW, height: bh, color: col });
      const valStr = String(Math.round(d.value * 100) / 100);
      const vw = fonts.regular.widthOfTextAtSize(valStr, 8);
      page.drawText(valStr, {
        x: bx + (barW - vw) / 2,
        y: plotY + bh + 3,
        size: 8,
        font: fonts.regular,
        color: hexToRgb(palette.muted),
      });
      const lbl = truncateText(d.label, fonts.regular, 8.5, slotW - 4);
      const lw = fonts.regular.widthOfTextAtSize(lbl, 8.5);
      page.drawText(lbl, {
        x: bx + (barW - lw) / 2,
        y: plotY - 14,
        size: 8.5,
        font: fonts.regular,
        color: hexToRgb(palette.muted),
      });
    });
  }
}

function drawWrappedInBox(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  font: PDFFont,
  fontSize: number,
  align: 'left' | 'center' | 'right',
  color: RGB,
  opacity: number,
): void {
  const lines = wrapTextLines(text, font, fontSize, Math.max(20, w));
  const lead = fontSize * 1.32;
  let cy = y + h - fontSize - 4;
  for (const line of lines) {
    if (cy < y) break;
    const tw = font.widthOfTextAtSize(line, fontSize);
    const tx = align === 'center' ? x + (w - tw) / 2 : align === 'right' ? x + w - tw : x;
    page.drawText(line, { x: tx, y: cy, size: fontSize, font, color, opacity });
    cy -= lead;
  }
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function decodeBase64Bytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return Uint8Array.from(Buffer.from(b64, 'base64'));
}
