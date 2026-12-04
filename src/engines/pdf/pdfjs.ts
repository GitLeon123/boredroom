import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDF_ERROR_QUIPS } from '@/core/humor';

// Configure offline bundled PDF.js worker once
if (typeof workerUrl === 'string' && workerUrl.length > 0) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
}

export type PdfJsDocument = pdfjsLib.PDFDocumentProxy;
export type PdfJsPage = pdfjsLib.PDFPageProxy;

export interface PdfOutlineItem {
  title: string;
  page: number | null; // 1-indexed
  items: PdfOutlineItem[];
}

export interface PdfNormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfTextSpan extends PdfNormalizedRect {
  str: string;
  fontSize: number;
  hasEOL: boolean;
}

export interface PdfPageText {
  page: number; // 1-indexed
  width: number;
  height: number;
  fullText: string;
  spans: PdfTextSpan[];
}

export interface PdfSearchMatch {
  page: number; // 1-indexed
  matchIndex: number;
  text: string;
  snippet: string;
  rects: PdfNormalizedRect[];
}

export class PdfLoadError extends Error {
  readonly code: 'notAPdf' | 'passwordRequired' | 'incorrectPassword' | 'corrupt' | 'generic';
  readonly quip: string;

  constructor(
    code: PdfLoadError['code'],
    message: string,
    quip: string,
  ) {
    super(message);
    this.name = 'PdfLoadError';
    this.code = code;
    this.quip = quip;
  }
}

export async function toPdfBytes(source: Uint8Array | ArrayBuffer | Blob): Promise<Uint8Array> {
  if (source instanceof Uint8Array) {
    // Always copy so PDF.js worker transfer never detaches caller's buffer
    return new Uint8Array(source);
  }
  if (source instanceof ArrayBuffer) {
    return new Uint8Array(source.slice(0));
  }
  const buf = await source.arrayBuffer();
  return new Uint8Array(buf);
}

export function hasPdfHeader(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.length, 1024);
  for (let i = 0; i <= limit - 5; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

export async function loadPdfDocument(
  source: Uint8Array | ArrayBuffer | Blob,
  password?: string,
): Promise<PdfJsDocument> {
  const bytes = await toPdfBytes(source);
  if (!hasPdfHeader(bytes)) {
    throw new PdfLoadError('notAPdf', 'File does not contain a valid %PDF- header.', PDF_ERROR_QUIPS.notAPdf);
  }

  const task = pdfjsLib.getDocument({
    data: bytes,
    ...(password !== undefined ? { password } : {}),
  });

  try {
    return await task.promise;
  } catch (err: unknown) {
    const e = err as { name?: string; code?: number; message?: string } | null;
    if (e?.name === 'PasswordException') {
      const isIncorrect = e.code === 2;
      throw new PdfLoadError(
        isIncorrect ? 'incorrectPassword' : 'passwordRequired',
        isIncorrect ? 'Incorrect PDF password.' : 'This PDF requires a password.',
        PDF_ERROR_QUIPS.encrypted,
      );
    }
    if (e?.name === 'InvalidPDFException') {
      throw new PdfLoadError(
        'corrupt',
        e.message || 'Invalid or corrupted PDF structure.',
        PDF_ERROR_QUIPS.corrupt,
      );
    }
    throw new PdfLoadError(
      'generic',
      e?.message || 'Failed to decode PDF document.',
      PDF_ERROR_QUIPS.generic,
    );
  }
}

export interface RenderPdfPageOptions {
  scale?: number;
  rotation?: number;
  dpr?: number;
}

export interface RenderPdfPageResult {
  width: number;
  height: number;
  cancel: () => void;
  promise: Promise<void>;
}

/**
 * Renders a PDF page onto an HTMLCanvasElement at HiDPI resolution.
 */
export async function renderPdfPageToCanvas(
  doc: PdfJsDocument,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  options: RenderPdfPageOptions = {},
): Promise<RenderPdfPageResult> {
  const page = await doc.getPage(pageNumber);
  const scale = options.scale ?? 1.5;
  const dpr = options.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const effectiveRotation =
    options.rotation !== undefined ? (page.rotate + options.rotation) % 360 : undefined;

  const viewport = page.getViewport({
    scale,
    ...(effectiveRotation !== undefined ? { rotation: effectiveRotation } : {}),
  });

  const cssWidth = Math.max(1, Math.floor(viewport.width));
  const cssHeight = Math.max(1, Math.floor(viewport.height));
  canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
  canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { width: cssWidth, height: cssHeight, cancel: () => {}, promise: Promise.resolve() };
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({
    canvas,
    canvasContext: ctx,
    viewport,
    transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
  });

  const promise = renderTask.promise.catch((err: unknown) => {
    const name = (err as { name?: string } | null)?.name;
    if (name === 'RenderingCancelledException') return;
    throw err;
  });

  return {
    width: cssWidth,
    height: cssHeight,
    cancel: () => renderTask.cancel(),
    promise,
  };
}

/**
 * Renders a lightweight thumbnail PNG data URL for a PDF page.
 */
export async function renderPdfThumbnailDataUrl(
  doc: PdfJsDocument,
  pageNumber: number,
  targetWidth = 148,
): Promise<string> {
  if (typeof document === 'undefined') return '';
  const page = await doc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.max(0.15, Math.min(1.5, targetWidth / Math.max(1, baseViewport.width)));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  return canvas.toDataURL('image/png');
}

/**
 * Extracts text spans with normalized top-left (0..1) bounding boxes from a PDF page.
 */
export async function extractPageText(
  doc: PdfJsDocument,
  pageNumber: number,
): Promise<PdfPageText> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();

  const spans: PdfTextSpan[] = [];
  const pieces: string[] = [];

  for (const item of textContent.items) {
    if (!('str' in item)) continue;
    const str = item.str;
    if (!str && !item.hasEOL) continue;

    // Combine viewport transform with item transform to map into top-left space
    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontHeight = Math.max(4, Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 10);
    const xPx = tx[4];
    const yBaselinePx = tx[5];
    const yTopPx = yBaselinePx - fontHeight * 0.85;
    const wPx = Math.max(1, item.width * viewport.scale);

    const x = clamp01(xPx / Math.max(1, viewport.width));
    const y = clamp01(yTopPx / Math.max(1, viewport.height));
    const w = clamp01(wPx / Math.max(1, viewport.width));
    const h = clamp01((fontHeight * 1.15) / Math.max(1, viewport.height));

    spans.push({
      str,
      x,
      y,
      w,
      h,
      fontSize: fontHeight,
      hasEOL: Boolean(item.hasEOL),
    });

    pieces.push(str);
    if (item.hasEOL) pieces.push('\n');
    else if (str && !str.endsWith(' ')) pieces.push(' ');
  }

  return {
    page: pageNumber,
    width: viewport.width,
    height: viewport.height,
    fullText: pieces.join('').replace(/[ \t]+\n/g, '\n').trim(),
    spans,
  };
}

export async function extractAllPdfText(doc: PdfJsDocument): Promise<PdfPageText[]> {
  const pages: PdfPageText[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    pages.push(await extractPageText(doc, p));
  }
  return pages;
}

/**
 * Case-insensitive cross-span text search across extracted PDF pages, returning
 * exact normalized bounding rectangles and context snippets.
 */
export function searchPdfText(pages: readonly PdfPageText[], query: string): PdfSearchMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const matches: PdfSearchMatch[] = [];
  let matchIndex = 0;

  for (const page of pages) {
    // Build a flat string with character-to-span index mapping
    const chars: string[] = [];
    const spanForChar: number[] = [];
    const charOffsetInSpan: number[] = [];

    page.spans.forEach((span, sIdx) => {
      for (let i = 0; i < span.str.length; i++) {
        chars.push(span.str[i]);
        spanForChar.push(sIdx);
        charOffsetInSpan.push(i);
      }
      if (span.hasEOL) {
        chars.push('\n');
        spanForChar.push(-1);
        charOffsetInSpan.push(0);
      } else if (span.str.length > 0 && !span.str.endsWith(' ')) {
        chars.push(' ');
        spanForChar.push(-1);
        charOffsetInSpan.push(0);
      }
    });

    const combined = chars.join('');
    const lower = combined.toLowerCase();

    let pos = 0;
    while ((pos = lower.indexOf(needle, pos)) !== -1) {
      const end = pos + needle.length;
      const rects: PdfNormalizedRect[] = [];

      // Group matched character indices by span for tight sub-span bounding boxes
      const perSpan = new Map<number, { minChar: number; maxChar: number }>();
      for (let c = pos; c < end; c++) {
        const sIdx = spanForChar[c];
        if (sIdx < 0) continue;
        const offset = charOffsetInSpan[c];
        const prev = perSpan.get(sIdx);
        if (!prev) {
          perSpan.set(sIdx, { minChar: offset, maxChar: offset });
        } else {
          prev.minChar = Math.min(prev.minChar, offset);
          prev.maxChar = Math.max(prev.maxChar, offset);
        }
      }

      for (const [sIdx, bounds] of perSpan.entries()) {
        const sp = page.spans[sIdx];
        const len = Math.max(1, sp.str.length);
        const fracStart = bounds.minChar / len;
        const fracEnd = (bounds.maxChar + 1) / len;
        rects.push({
          x: clamp01(sp.x + sp.w * fracStart),
          y: sp.y,
          w: clamp01(sp.w * Math.max(0.01, fracEnd - fracStart)),
          h: sp.h,
        });
      }

      const snipStart = Math.max(0, pos - 36);
      const snipEnd = Math.min(combined.length, end + 44);
      const snippet = combined
        .slice(snipStart, snipEnd)
        .replace(/\s+/g, ' ')
        .trim();

      matches.push({
        page: page.page,
        matchIndex: matchIndex++,
        text: combined.slice(pos, end),
        snippet: `${snipStart > 0 ? '…' : ''}${snippet}${snipEnd < combined.length ? '…' : ''}`,
        rects,
      });

      pos += Math.max(1, needle.length);
    }
  }

  return matches;
}

/**
 * Reads hierarchical PDF outline / Table of Contents with 1-indexed page numbers.
 */
export async function readPdfOutline(doc: PdfJsDocument): Promise<PdfOutlineItem[]> {
  const rawOutline = await doc.getOutline();
  if (!rawOutline || rawOutline.length === 0) return [];

  const resolveDestPage = async (dest: unknown): Promise<number | null> => {
    try {
      let resolved: unknown = dest;
      if (typeof dest === 'string') {
        resolved = await doc.getDestination(dest);
      }
      if (Array.isArray(resolved) && resolved.length > 0) {
        const ref = resolved[0];
        if (typeof ref === 'number') return ref + 1;
        if (ref && typeof ref === 'object') {
          const idx = await doc.getPageIndex(ref as Parameters<PdfJsDocument['getPageIndex']>[0]);
          return idx + 1;
        }
      }
    } catch {
      // Unresolvable outline destination
    }
    return null;
  };

  type RawOutlineNode = Awaited<ReturnType<PdfJsDocument['getOutline']>> extends (infer U)[] | null
    ? U
    : never;

  const convert = async (nodes: RawOutlineNode[]): Promise<PdfOutlineItem[]> => {
    const out: PdfOutlineItem[] = [];
    for (const node of nodes) {
      const page = await resolveDestPage(node.dest);
      const children = node.items && node.items.length > 0 ? await convert(node.items) : [];
      out.push({ title: node.title || 'Untitled', page, items: children });
    }
    return out;
  };

  return convert(rawOutline);
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export { pdfjsLib };
