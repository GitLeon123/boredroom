import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type { PdfAnnotation, SketchStroke } from '@/core/models';
import { hexToRgb, sanitizeWinAnsi, wrapTextLines } from './generator';

export interface PdfPageOp {
  /** 0-indexed page number in the source PDF */
  pageIndex: number;
  /** Optional clockwise rotation delta in degrees (e.g. 90, 180, -90) */
  rotateDelta?: number;
}

/**
 * Permanently burns Squint annotations (highlights, underlines, strikethroughs,
 * sticky notes, text boxes, vector ink strokes, rects, arrows, corporate stamps,
 * drawn/typed signatures, and opaque black redaction bars) into spec-compliant PDF bytes.
 * All annotation coordinates use normalized 0..1 page fractions with top-left origin.
 */
export async function burnAnnotationsIntoPdf(
  pdfBytes: Uint8Array,
  annotations: readonly PdfAnnotation[],
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.TimesRomanItalic);

  const pages = pdf.getPages();

  for (const ann of annotations) {
    const pageIdx = ann.page - 1;
    if (pageIdx < 0 || pageIdx >= pages.length) continue;
    const page = pages[pageIdx];
    const { width: pageW, height: pageH } = page.getSize();

    const toBox = (r: { x: number; y: number; w: number; h: number }) => {
      const px = r.x * pageW;
      const pw = Math.max(1, r.w * pageW);
      const ph = Math.max(1, r.h * pageH);
      const py = pageH - (r.y + r.h) * pageH;
      return { px, py, pw, ph };
    };

    const rects =
      ann.rects && ann.rects.length > 0
        ? ann.rects
        : [{ x: ann.x, y: ann.y, w: ann.w, h: ann.h }];
    const box = toBox({ x: ann.x, y: ann.y, w: ann.w, h: ann.h });
    const color = hexToRgb(ann.color, [250, 204, 21]);
    const opacity = ann.opacity !== undefined ? Math.min(1, Math.max(0.05, ann.opacity)) : undefined;

    switch (ann.kind) {
      case 'highlight': {
        for (const r of rects) {
          const b = toBox(r);
          page.drawRectangle({
            x: b.px,
            y: b.py,
            width: b.pw,
            height: b.ph,
            color,
            opacity: opacity ?? 0.34,
          });
        }
        break;
      }

      case 'underline': {
        for (const r of rects) {
          const b = toBox(r);
          page.drawLine({
            start: { x: b.px, y: b.py + 1.5 },
            end: { x: b.px + b.pw, y: b.py + 1.5 },
            thickness: Math.max(1.4, Math.min(3, b.ph * 0.12)),
            color,
            opacity: opacity ?? 0.92,
          });
        }
        break;
      }

      case 'strikethrough': {
        for (const r of rects) {
          const b = toBox(r);
          const midY = b.py + b.ph * 0.5;
          page.drawLine({
            start: { x: b.px, y: midY },
            end: { x: b.px + b.pw, y: midY },
            thickness: Math.max(1.4, Math.min(3, b.ph * 0.12)),
            color,
            opacity: opacity ?? 0.92,
          });
        }
        break;
      }

      case 'sticky_note': {
        const noteText = ann.text?.trim() || 'Note';
        const noteW = Math.max(115, Math.min(200, box.pw));
        const lines = wrapTextLines(noteText, regular, 8.5, noteW - 14).slice(0, 6);
        const noteH = Math.max(32, lines.length * 11.5 + 16);
        const ny = Math.max(12, pageH - ann.y * pageH - noteH);
        const nx = Math.min(pageW - noteW - 8, Math.max(8, box.px));
        page.drawRectangle({
          x: nx,
          y: ny,
          width: noteW,
          height: noteH,
          color: rgb(254 / 255, 249 / 255, 195 / 255),
          borderColor: hexToRgb(ann.color, [217, 119, 6]),
          borderWidth: 1,
          opacity: opacity ?? 0.96,
        });
        let ty = ny + noteH - 12;
        for (const line of lines) {
          page.drawText(line, {
            x: nx + 7,
            y: ty,
            size: 8.5,
            font: regular,
            color: rgb(45 / 255, 42 / 255, 36 / 255),
          });
          ty -= 11.5;
        }
        break;
      }

      case 'textbox': {
        const text = ann.text?.trim() || '';
        const fontSize = Math.max(8, Math.min(18, box.ph * 0.48 || 11));
        page.drawRectangle({
          x: box.px,
          y: box.py,
          width: Math.max(40, box.pw),
          height: Math.max(18, box.ph),
          color: rgb(1, 1, 1),
          borderColor: color,
          borderWidth: 0.75,
          opacity: 0.9,
        });
        const lines = wrapTextLines(text, regular, fontSize, Math.max(30, box.pw - 8));
        let ty = box.py + Math.max(18, box.ph) - fontSize - 3;
        for (const line of lines) {
          if (ty < box.py) break;
          page.drawText(line, {
            x: box.px + 4,
            y: ty,
            size: fontSize,
            font: regular,
            color,
          });
          ty -= fontSize * 1.25;
        }
        break;
      }

      case 'ink': {
        drawSketchStrokesOnPage(page, ann.strokes ?? [], pageW, pageH, color, opacity ?? 0.95);
        break;
      }

      case 'rect': {
        page.drawRectangle({
          x: box.px,
          y: box.py,
          width: box.pw,
          height: box.ph,
          borderColor: color,
          borderWidth: 2,
          opacity: opacity ?? 0.95,
        });
        break;
      }

      case 'arrow': {
        const startX = ann.x * pageW;
        const startY = pageH - ann.y * pageH;
        const endX = (ann.x + ann.w) * pageW;
        const endY = pageH - (ann.y + ann.h) * pageH;
        page.drawLine({
          start: { x: startX, y: startY },
          end: { x: endX, y: endY },
          thickness: 2.2,
          color,
          opacity: opacity ?? 0.95,
        });
        const angle = Math.atan2(endY - startY, endX - startX);
        const headLen = 11;
        const leftAngle = angle + Math.PI * 0.82;
        const rightAngle = angle - Math.PI * 0.82;
        page.drawLine({
          start: { x: endX, y: endY },
          end: { x: endX + Math.cos(leftAngle) * headLen, y: endY + Math.sin(leftAngle) * headLen },
          thickness: 2.2,
          color,
          opacity: opacity ?? 0.95,
        });
        page.drawLine({
          start: { x: endX, y: endY },
          end: { x: endX + Math.cos(rightAngle) * headLen, y: endY + Math.sin(rightAngle) * headLen },
          thickness: 2.2,
          color,
          opacity: opacity ?? 0.95,
        });
        break;
      }

      case 'stamp': {
        const label = sanitizeWinAnsi((ann.stampLabel || ann.text || 'APPROVED').toUpperCase());
        const fontSize = Math.max(10, Math.min(20, box.ph * 0.44));
        const textW = bold.widthOfTextAtSize(label, fontSize);
        const sw = Math.max(box.pw, textW + 22);
        const sh = Math.max(box.ph, fontSize + 14);
        const rot = degrees(-7);
        page.drawRectangle({
          x: box.px,
          y: box.py,
          width: sw,
          height: sh,
          borderColor: color,
          borderWidth: 2.2,
          color: rgb(1, 1, 1),
          opacity: 0.14,
          borderOpacity: opacity ?? 0.88,
          rotate: rot,
        });
        page.drawText(label, {
          x: box.px + (sw - textW) / 2,
          y: box.py + (sh - fontSize) / 2 + 2,
          size: fontSize,
          font: bold,
          color,
          opacity: opacity ?? 0.88,
          rotate: rot,
        });
        break;
      }

      case 'signature': {
        if (ann.strokes && ann.strokes.length > 0) {
          drawSignatureStrokesInBox(page, ann.strokes, box, pageW, pageH, color);
        } else if (ann.text?.trim()) {
          const sigText = sanitizeWinAnsi(ann.text.trim());
          const fontSize = Math.max(14, Math.min(30, box.ph * 0.62));
          page.drawText(sigText, {
            x: box.px + 6,
            y: box.py + Math.max(4, (box.ph - fontSize) / 2),
            size: fontSize,
            font: italic,
            color: hexToRgb(ann.color, [20, 35, 90]),
            opacity: opacity ?? 0.95,
          });
        }
        break;
      }

      case 'redaction': {
        // True opaque solid black redaction bars
        for (const r of rects) {
          const b = toBox(r);
          page.drawRectangle({
            x: b.px,
            y: b.py,
            width: b.pw,
            height: b.ph,
            color: rgb(0, 0, 0),
            opacity: 1,
          });
        }
        break;
      }

      case 'bookmark':
        // Navigational bookmark — kept non-destructive on burned PDF page
        break;
    }
  }

  return pdf.save();
}

function drawSketchStrokesOnPage(
  page: ReturnType<PDFDocument['getPages']>[number],
  strokes: readonly SketchStroke[],
  pageW: number,
  pageH: number,
  fallbackColor: ReturnType<typeof rgb>,
  defaultOpacity: number,
): void {
  for (const stroke of strokes) {
    if (stroke.points.length < 2) continue;
    const strokeCol =
      stroke.color && stroke.color !== 'ink' ? hexToRgb(stroke.color) : fallbackColor;
    const thick = Math.max(1, Math.min(14, stroke.size || 2));
    const op = Math.min(1, Math.max(0.1, stroke.opacity ?? defaultOpacity));
    // Detect normalized (0..1) vs pixel coordinates
    const isNorm = stroke.points.every(([px, py]) => px >= -0.05 && px <= 1.05 && py >= -0.05 && py <= 1.05);

    for (let i = 0; i < stroke.points.length - 1; i++) {
      const [x1, y1] = stroke.points[i];
      const [x2, y2] = stroke.points[i + 1];
      page.drawLine({
        start: { x: isNorm ? x1 * pageW : x1, y: pageH - (isNorm ? y1 * pageH : y1) },
        end: { x: isNorm ? x2 * pageW : x2, y: pageH - (isNorm ? y2 * pageH : y2) },
        thickness: thick,
        color: strokeCol,
        opacity: op,
      });
    }
  }
}

function drawSignatureStrokesInBox(
  page: ReturnType<PDFDocument['getPages']>[number],
  strokes: readonly SketchStroke[],
  box: { px: number; py: number; pw: number; ph: number },
  pageW: number,
  pageH: number,
  fallbackColor: ReturnType<typeof rgb>,
): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    for (const [px, py] of s.points) {
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
  }
  if (!Number.isFinite(minX)) return;

  // If stroke points are already normalized 0..1 page coordinates outside box, map into box cleanly
  const spanX = Math.max(1e-4, maxX - minX);
  const spanY = Math.max(1e-4, maxY - minY);
  const pad = 4;
  const availW = Math.max(4, box.pw - pad * 2);
  const availH = Math.max(4, box.ph - pad * 2);
  const scale = Math.min(availW / spanX, availH / spanY);

  const isDirectPageCoords = maxX <= 1.05 && maxY <= 1.05 && box.pw <= 1;
  if (isDirectPageCoords) {
    drawSketchStrokesOnPage(page, strokes, pageW, pageH, fallbackColor, 0.95);
    return;
  }

  for (const stroke of strokes) {
    if (stroke.points.length < 2) continue;
    const col = stroke.color && stroke.color !== 'ink' ? hexToRgb(stroke.color) : fallbackColor;
    const thick = Math.max(1.2, Math.min(4, stroke.size * 0.7 || 1.8));
    for (let i = 0; i < stroke.points.length - 1; i++) {
      const [x1, y1] = stroke.points[i];
      const [x2, y2] = stroke.points[i + 1];
      const sx1 = box.px + pad + (x1 - minX) * scale;
      const sy1 = box.py + box.ph - pad - (y1 - minY) * scale;
      const sx2 = box.px + pad + (x2 - minX) * scale;
      const sy2 = box.py + box.ph - pad - (y2 - minY) * scale;
      page.drawLine({
        start: { x: sx1, y: sy1 },
        end: { x: sx2, y: sy2 },
        thickness: thick,
        color: col,
        opacity: 0.96,
      });
    }
  }
}

/**
 * Reorders, rotates, deletes, or extracts pages from a PDF according to `ops`.
 */
export async function organizePdfPages(
  pdfBytes: Uint8Array,
  ops: readonly PdfPageOp[],
): Promise<Uint8Array> {
  const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const total = src.getPageCount();
  const validOps = ops.filter((op) => op.pageIndex >= 0 && op.pageIndex < total);

  if (validOps.length === 0) {
    throw new Error('Cannot produce a PDF with zero pages.');
  }

  const dest = await PDFDocument.create();
  const copiedPages = await dest.copyPages(
    src,
    validOps.map((o) => o.pageIndex),
  );

  copiedPages.forEach((copied, idx) => {
    const delta = validOps[idx].rotateDelta ?? 0;
    if (delta !== 0) {
      const prevAngle = copied.getRotation().angle;
      const nextAngle = (((prevAngle + delta) % 360) + 360) % 360;
      copied.setRotation(degrees(nextAngle));
    }
    dest.addPage(copied);
  });

  return dest.save();
}

/**
 * Extracts a subset of 0-based page indices into a brand-new PDF document.
 */
export async function extractPdfPages(
  pdfBytes: Uint8Array,
  pageIndices: readonly number[],
): Promise<Uint8Array> {
  return organizePdfPages(
    pdfBytes,
    pageIndices.map((pageIndex) => ({ pageIndex })),
  );
}

/**
 * Merges multiple PDF byte arrays into a single combined PDF document.
 */
export async function mergePdfs(pdfByteArrays: readonly Uint8Array[]): Promise<Uint8Array> {
  if (pdfByteArrays.length === 0) {
    throw new Error('Provide at least one PDF to merge.');
  }
  const merged = await PDFDocument.create();
  for (const bytes of pdfByteArrays) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const indices = src.getPageIndices();
    const pages = await merged.copyPages(src, indices);
    for (const p of pages) merged.addPage(p);
  }
  return merged.save();
}

export async function getPdfPageCount(pdfBytes: Uint8Array): Promise<number> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  return doc.getPageCount();
}
