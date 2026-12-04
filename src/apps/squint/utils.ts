import getStroke from 'perfect-freehand';
import type { PdfAnnotation, PdfAnnotationKind, SketchStroke, SquintWorkspace } from '@/core';
import { clamp, nowIso } from '@/core';
import type { DriveService } from '@/storage';
import { SAMPLE_SQUINT_ID, buildBlankSquintWorkspace } from '@/storage';
import type { PdfPageText } from '@/engines/pdf';

export type SquintViewMode = 'continuous' | 'single' | 'spread';
export type SquintLeftTab = 'thumbnails' | 'outline' | 'bookmarks';
export type SquintRightTab = 'annotate' | 'signatures' | 'organize' | 'extract';

export type SquintTool =
  | 'select'
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'sticky_note'
  | 'textbox'
  | 'ink'
  | 'rect'
  | 'arrow'
  | 'redaction'
  | 'stamp'
  | 'signature';

export const SQUINT_MODE_ZOOM = 4.0;
export const SQUINT_MIN_ZOOM = 0.35;
export const SQUINT_MAX_ZOOM = 4.0;

export const SQUINT_ZOOM_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 3.0, 4.0] as const;

export const SQUINT_ANNOTATION_COLORS = [
  { value: '#FDE047', label: 'Yellow', color: '#FDE047' },
  { value: '#FBBF24', label: 'Amber', color: '#FBBF24' },
  { value: '#86EFAC', label: 'Mint', color: '#86EFAC' },
  { value: '#93C5FD', label: 'Sky', color: '#93C5FD' },
  { value: '#FDA4AF', label: 'Rose', color: '#FDA4AF' },
  { value: '#C4B5FD', label: 'Violet', color: '#C4B5FD' },
  { value: '#DC2626', label: 'Crimson', color: '#DC2626' },
  { value: '#1D1D1F', label: 'Ink', color: '#1D1D1F' },
] as const;

export const SIGNATURE_FONTS = [
  { id: 'serif', label: 'Editorial Italic', css: "'Source Serif 4', Georgia, serif" },
  { id: 'cursive', label: 'Handwritten', css: "'Brush Script MT', 'Segoe Script', 'Snell Roundhand', cursive" },
  { id: 'mono', label: 'Executive Stamp', css: "'JetBrains Mono', monospace" },
] as const;

export function getSignatureFontCss(font?: string): string {
  return SIGNATURE_FONTS.find((f) => f.id === font)?.css ?? SIGNATURE_FONTS[0].css;
}

/**
 * Converts a perfect-freehand polygon into a smooth SVG path `d` string.
 */
export function getSvgPathFromStroke(points: number[][]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M ${x.toFixed(2)} ${y.toFixed(2)} L ${(x + 0.1).toFixed(2)} ${(y + 0.1).toFixed(2)}`;
  }

  const d: string[] = [];
  const first = points[0];
  d.push(`M ${first[0].toFixed(2)} ${first[1].toFixed(2)}`);

  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    d.push(`Q ${x0.toFixed(2)} ${y0.toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`);
  }
  d.push('Z');
  return d.join(' ');
}

export function buildFreehandPath(
  points: readonly [number, number, number?][],
  size: number,
): string {
  if (points.length === 0) return '';
  const input = points.map(([x, y, p]) => [x, y, p ?? 0.5]);
  const outline = getStroke(input, {
    size,
    thinning: 0.45,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure: true,
  });
  return getSvgPathFromStroke(outline);
}

/**
 * Maps a screen pointer position over a rotated page frame back into
 * unrotated normalized 0..1 page coordinates (top-left origin).
 */
export function clientPointToPageNorm(
  clientX: number,
  clientY: number,
  frameRect: DOMRect,
  rotationDeg: number,
): { x: number; y: number } {
  const rx = clamp((clientX - frameRect.left) / Math.max(1, frameRect.width), 0, 1);
  const ry = clamp((clientY - frameRect.top) / Math.max(1, frameRect.height), 0, 1);
  const rot = ((rotationDeg % 360) + 360) % 360;

  if (rot === 90) return { x: ry, y: 1 - rx };
  if (rot === 180) return { x: 1 - rx, y: 1 - ry };
  if (rot === 270) return { x: 1 - ry, y: rx };
  return { x: rx, y: ry };
}

export function getRotatedDimensions(
  width: number,
  height: number,
  rotationDeg: number,
): { outerWidth: number; outerHeight: number } {
  const rot = ((rotationDeg % 360) + 360) % 360;
  if (rot === 90 || rot === 270) {
    return { outerWidth: height, outerHeight: width };
  }
  return { outerWidth: width, outerHeight: height };
}

export function annotationKindLabel(kind: PdfAnnotationKind): string {
  switch (kind) {
    case 'highlight':
      return 'Highlight';
    case 'underline':
      return 'Underline';
    case 'strikethrough':
      return 'Strikethrough';
    case 'sticky_note':
      return 'Sticky Note';
    case 'textbox':
      return 'Text Box';
    case 'ink':
      return 'Ink Drawing';
    case 'rect':
      return 'Rectangle';
    case 'arrow':
      return 'Arrow';
    case 'stamp':
      return 'Stamp';
    case 'signature':
      return 'Signature';
    case 'redaction':
      return 'Redaction';
    case 'bookmark':
      return 'Bookmark';
  }
}

export function formatExtractedTextForTypo(
  title: string,
  pages: readonly PdfPageText[],
  scope: 'page' | 'all',
  currentPage: number,
): string {
  const subset =
    scope === 'page' ? pages.filter((p) => p.page === currentPage) : [...pages];
  if (subset.length === 0) return '';
  if (subset.length === 1) {
    return `# ${title} — Page ${subset[0].page}\n\n${subset[0].fullText}`;
  }
  return subset
    .map((p) => `## Page ${p.page}\n\n${p.fullText}`)
    .join('\n\n---\n\n');
}

export function getSignatureViewBox(strokes: readonly SketchStroke[]): {
  minX: number;
  minY: number;
  width: number;
  height: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    for (const [x, y] of s.points) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, width: 300, height: 100 };
  }
  const pad = 10;
  return {
    minX: minX - pad,
    minY: minY - pad,
    width: Math.max(20, maxX - minX + pad * 2),
    height: Math.max(20, maxY - minY + pad * 2),
  };
}

/**
 * Loads the hidden Squint sidecar workspace document (storing annotations & saved signatures)
 * from Drive, without polluting visible Hoard files.
 */
export async function loadSquintSidecar(
  drive: DriveService,
): Promise<{ fileId: string | null; workspace: SquintWorkspace }> {
  const sqFiles = await drive.listFilesForApp('squint', { includeHidden: true });
  const sidecar =
    sqFiles.find((f) => f.id === SAMPLE_SQUINT_ID && f.storageKind === 'document') ??
    sqFiles.find((f) => f.storageKind === 'document');

  if (sidecar) {
    const doc = await drive.getDocument<SquintWorkspace>(sidecar.id);
    if (doc && Array.isArray(doc.annotations)) {
      return {
        fileId: sidecar.id,
        workspace: {
          schemaVersion: 2,
          recentFileId: doc.recentFileId,
          annotations: doc.annotations,
          savedSignatures: Array.isArray(doc.savedSignatures) ? doc.savedSignatures : [],
          updatedAt: doc.updatedAt || nowIso(),
        },
      };
    }
    return { fileId: sidecar.id, workspace: buildBlankSquintWorkspace() };
  }

  return { fileId: null, workspace: buildBlankSquintWorkspace() };
}

export async function saveSquintSidecar(
  drive: DriveService,
  existingFileId: string | null,
  workspace: SquintWorkspace,
): Promise<string> {
  const payload: SquintWorkspace = {
    ...workspace,
    schemaVersion: 2,
    updatedAt: nowIso(),
  };

  if (existingFileId) {
    const saved = await drive.saveDocument(existingFileId, payload, { silent: true });
    if (saved) return existingFileId;
  }

  const created = await drive.createDocumentFile('squint', 'Squint Annotations', payload, {
    id: SAMPLE_SQUINT_ID,
    folderPath: '/Workspace',
    hidden: true,
    dedupeName: false,
  });
  return created.id;
}

export function remapAnnotationsAfterPageOps(
  annotations: readonly PdfAnnotation[],
  fileId: string,
  ops: readonly { pageIndex: number }[],
): PdfAnnotation[] {
  const oldToNew = new Map<number, number>();
  ops.forEach((op, newIdx) => {
    const oldPage1 = op.pageIndex + 1;
    if (!oldToNew.has(oldPage1)) {
      oldToNew.set(oldPage1, newIdx + 1);
    }
  });

  const out: PdfAnnotation[] = [];
  for (const ann of annotations) {
    if (ann.fileId !== fileId) {
      out.push(ann);
      continue;
    }
    const mapped = oldToNew.get(ann.page);
    if (mapped !== undefined) {
      out.push({ ...ann, page: mapped });
    }
  }
  return out;
}
