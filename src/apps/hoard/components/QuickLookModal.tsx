import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import {
  APP_REGISTRY,
  cleanDisplayName,
  formatBytes,
  humanKindLabel,
  isImageMime,
  type FileMeta,
} from '@/core';
import { AppIcon } from '@/components';
import { useWorkspace } from '@/storage';
import type { PdfJsDocument } from '@/engines/pdf';
import { parseDelimited } from '@/engines/ooxml';
import {
  buildRichDocPreview,
  isAudioFile,
  isPdfFile,
  isTextLikeBlob,
  isVideoFile,
  type RichDocPreview,
} from '../utils';

export interface QuickLookModalProps {
  file: FileMeta | null;
  filesList: readonly FileMeta[];
  onSelectFile: (file: FileMeta) => void;
  onClose: () => void;
  onOpenInApp: (file: FileMeta) => void;
  onDownload: (file: FileMeta) => Promise<void>;
}

export function QuickLookModal({
  file,
  filesList,
  onSelectFile,
  onClose,
  onOpenInApp,
  onDownload,
}: QuickLookModalProps) {
  const { drive } = useWorkspace();
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [imgZoom, setImgZoom] = useState(1);
  const [rawText, setRawText] = useState<string | null>(null);
  const [mdRendered, setMdRendered] = useState(true);
  const [docPreview, setDocPreview] = useState<RichDocPreview | null>(null);

  // Live PDF preview state
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfTotalPages, setPdfTotalPages] = useState(0);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const currentIdx = file ? filesList.findIndex((f) => f.id === file.id) : -1;
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < filesList.length - 1;

  // Keyboard navigation (Space / Esc closes, Left / Right navigates files)
  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'ArrowLeft' && hasPrev) {
        e.preventDefault();
        onSelectFile(filesList[currentIdx - 1]);
      } else if (e.key === 'ArrowRight' && hasNext) {
        e.preventDefault();
        onSelectFile(filesList[currentIdx + 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentIdx, file, filesList, hasNext, hasPrev, onClose, onSelectFile]);

  // Load content for active file
  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    let createdUrl: string | null = null;
    let loadedPdf: PdfJsDocument | null = null;

    setMediaUrl(null);
    setImgZoom(1);
    setRawText(null);
    setDocPreview(null);
    setPdfDoc(null);
    setPdfPage(1);
    setPdfTotalPages(0);
    setPdfError(null);

    const load = async () => {
      if (isPdfFile(file) && file.storageKind === 'blob') {
        try {
          const bytes = await drive.getBlobBytes(file.id);
          if (!bytes || cancelled) return;
          const { loadPdfDocument } = await import('@/engines/pdf');
          const doc = await loadPdfDocument(bytes);
          if (cancelled) {
            await doc.loadingTask.destroy().catch(() => {});
            return;
          }
          loadedPdf = doc;
          setPdfDoc(doc);
          setPdfTotalPages(doc.numPages);
          setPdfPage(1);
        } catch (err) {
          if (!cancelled) {
            setPdfError(err instanceof Error ? err.message : 'Unable to preview PDF.');
          }
        }
        return;
      }

      if (
        file.storageKind === 'blob' &&
        (isImageMime(file.mimeType) || isAudioFile(file) || isVideoFile(file))
      ) {
        const blob = await drive.getBlob(file.id);
        if (!cancelled && blob) {
          createdUrl = URL.createObjectURL(blob);
          setMediaUrl(createdUrl);
        }
        return;
      }

      if (isTextLikeBlob(file)) {
        const bytes = await drive.getBlobBytes(file.id);
        if (!cancelled && bytes) {
          const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 180_000));
          setRawText(text);
        }
        return;
      }

      if (file.storageKind === 'document') {
        const data = await drive.getDocument(file.id);
        if (!cancelled && data) {
          setDocPreview(buildRichDocPreview(file, data));
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
      if (loadedPdf) void loadedPdf.loadingTask.destroy().catch(() => {});
    };
  }, [drive, file]);

  // Render active PDF page onto canvas
  useEffect(() => {
    if (!pdfDoc || !pdfCanvasRef.current) return;
    let cancelled = false;
    let cancelRender: (() => void) | null = null;

    const draw = async () => {
      const canvas = pdfCanvasRef.current;
      if (!canvas) return;
      const { renderPdfPageToCanvas } = await import('@/engines/pdf');
      const task = await renderPdfPageToCanvas(pdfDoc, pdfPage, canvas, { scale: 1.2 });
      cancelRender = task.cancel;
      if (cancelled) {
        task.cancel();
        return;
      }
      await task.promise;
    };

    void draw();
    return () => {
      cancelled = true;
      cancelRender?.();
    };
  }, [pdfDoc, pdfPage]);

  if (!file) return null;

  const isImg = isImageMime(file.mimeType);
  const isPdf = isPdfFile(file);
  const isAudio = isAudioFile(file);
  const isVideo = isVideoFile(file);
  const lowerName = file.name.toLowerCase();
  const isMd = lowerName.endsWith('.md') || lowerName.endsWith('.markdown');
  const isJson = file.mimeType === 'application/json' || lowerName.endsWith('.json');
  const isCsv = lowerName.endsWith('.csv') || lowerName.endsWith('.tsv');

  const formattedText = (() => {
    if (rawText === null) return null;
    if (isJson) {
      try {
        return JSON.stringify(JSON.parse(rawText), null, 2);
      } catch {
        return rawText;
      }
    }
    return rawText;
  })();

  const csvRows = isCsv && rawText ? parseDelimited(rawText).slice(0, 30) : null;
  const renderedMdHtml =
    isMd && rawText && mdRendered
      ? DOMPurify.sanitize(marked.parse(rawText, { async: false }) as string)
      : null;

  return (
    <div
      className="hrd-ql-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="hrd-ql-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Quick Look: ${cleanDisplayName(file.name)}`}
      >
        {/* Header */}
        <div className="hrd-ql-header">
          <div className="hrd-ql-title-wrap">
            <AppIcon app={file.app} size="sm" />
            <div style={{ minWidth: 0 }}>
              <div className="hrd-ql-title">{cleanDisplayName(file.name)}</div>
              <div className="hrd-ql-meta">
                {humanKindLabel(file)} · {formatBytes(file.sizeBytes)} · {file.folderPath}
              </div>
            </div>
          </div>

          <div className="hrd-ql-header-actions">
            {isImg && (
              <>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  onClick={() => setImgZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  title="Zoom out"
                >
                  <ZoomOut size={14} />
                </button>
                <span className="br-tabular" style={{ fontSize: 12, minWidth: 42, textAlign: 'center' }}>
                  {Math.round(imgZoom * 100)}%
                </span>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  onClick={() => setImgZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  title="Zoom in"
                >
                  <ZoomIn size={14} />
                </button>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  onClick={() => setImgZoom(1)}
                  title="Reset zoom"
                >
                  <RotateCcw size={13} />
                </button>
              </>
            )}

            {isMd && rawText !== null && (
              <button
                type="button"
                className="br-btn br-btn-subtle br-btn-xs"
                onClick={() => setMdRendered((v) => !v)}
              >
                {mdRendered ? 'Raw' : 'Rendered'}
              </button>
            )}

            {file.app !== 'hoard' && !file.trashed && (
              <button
                type="button"
                className="br-btn br-btn-primary br-btn-sm"
                onClick={() => {
                  onClose();
                  onOpenInApp(file);
                }}
              >
                <FolderOpen size={13} /> Open in {APP_REGISTRY[file.app].name}
              </button>
            )}

            <button
              type="button"
              className="br-btn br-btn-subtle br-btn-sm"
              onClick={() => void onDownload(file)}
              title="Download"
            >
              <Download size={13} />
            </button>

            <button
              type="button"
              className="br-icon-btn"
              onClick={onClose}
              aria-label="Close Quick Look"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Stage */}
        <div className="hrd-ql-stage">
          {isImg && mediaUrl ? (
            <div className="hrd-ql-img-wrap">
              <img
                src={mediaUrl}
                alt={cleanDisplayName(file.name)}
                className="hrd-ql-img"
                style={{ transform: `scale(${imgZoom})` }}
              />
            </div>
          ) : isPdf ? (
            pdfError ? (
              <div className="hrd-ql-doc-card">
                <div style={{ fontWeight: 600 }}>Unable to preview PDF directly</div>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{pdfError}</div>
                <button
                  type="button"
                  className="br-btn br-btn-primary br-btn-sm"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => {
                    onClose();
                    onOpenInApp(file);
                  }}
                >
                  Open in Squint
                </button>
              </div>
            ) : (
              <canvas ref={pdfCanvasRef} className="hrd-ql-pdf-canvas" />
            )
          ) : isAudio && mediaUrl ? (
            <div className="hrd-ql-doc-card" style={{ alignItems: 'center' }}>
              <AppIcon app={file.app} size="lg" />
              <div style={{ fontWeight: 600 }}>{file.name}</div>
              <audio controls src={mediaUrl} style={{ width: '100%', maxWidth: 460 }} />
            </div>
          ) : isVideo && mediaUrl ? (
            <video
              controls
              src={mediaUrl}
              style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 10 }}
            />
          ) : renderedMdHtml !== null ? (
            <div
              className="hrd-ql-markdown"
              dangerouslySetInnerHTML={{ __html: renderedMdHtml }}
            />
          ) : csvRows && csvRows.length > 0 ? (
            <div className="hrd-ql-doc-card" style={{ overflowX: 'auto' }}>
              <table className="hrd-ql-mini-table">
                <tbody>
                  {csvRows.map((row, ri) => (
                    <tr key={ri}>
                      {row.slice(0, 8).map((cell, ci) => (
                        <td key={ci}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : formattedText !== null ? (
            <pre className="hrd-ql-code">{formattedText}</pre>
          ) : docPreview ? (
            <div className="hrd-ql-doc-card">
              <div>
                <h3 style={{ fontSize: 18 }}>{docPreview.headline}</h3>
                {docPreview.subline && (
                  <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {docPreview.subline}
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {docPreview.stats.map((st, idx) => (
                  <span key={idx} className="br-pill">
                    {st}
                  </span>
                ))}
              </div>

              {docPreview.tablePreview && docPreview.tablePreview.length > 0 && (
                <div style={{ overflowX: 'auto' }}>
                  <table className="hrd-ql-mini-table">
                    <tbody>
                      {docPreview.tablePreview.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <td key={ci}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {docPreview.excerptLines.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: 'var(--bg-surface-subtle)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: 13,
                    color: 'var(--text-primary)',
                  }}
                >
                  {docPreview.excerptLines.map((line, i) => (
                    <div key={i} style={{ lineHeight: 1.45 }}>
                      {line}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="hrd-ql-doc-card" style={{ alignItems: 'center', textAlign: 'center' }}>
              <AppIcon app={file.app} size="lg" />
              <div style={{ fontWeight: 600 }}>{cleanDisplayName(file.name)}</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                Binary file ({file.mimeType}) · {formatBytes(file.sizeBytes)}
              </div>
              <button
                type="button"
                className="br-btn br-btn-primary br-btn-sm"
                onClick={() => void onDownload(file)}
              >
                <Download size={13} /> Download File
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="hrd-ql-footer">
          <div className="hrd-ql-nav-group">
            <button
              type="button"
              className="br-btn br-btn-subtle br-btn-xs"
              disabled={!hasPrev}
              onClick={() => hasPrev && onSelectFile(filesList[currentIdx - 1])}
            >
              <ChevronLeft size={13} /> Prev
            </button>
            <span className="br-tabular">
              {currentIdx >= 0 ? `${currentIdx + 1} of ${filesList.length}` : ''}
            </span>
            <button
              type="button"
              className="br-btn br-btn-subtle br-btn-xs"
              disabled={!hasNext}
              onClick={() => hasNext && onSelectFile(filesList[currentIdx + 1])}
            >
              Next <ChevronRight size={13} />
            </button>
          </div>

          {isPdf && pdfTotalPages > 0 && (
            <div className="hrd-ql-nav-group">
              <button
                type="button"
                className="br-btn br-btn-subtle br-btn-xs"
                disabled={pdfPage <= 1}
                onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={13} />
              </button>
              <span className="br-tabular">
                Page {pdfPage} of {pdfTotalPages}
              </span>
              <button
                type="button"
                className="br-btn br-btn-subtle br-btn-xs"
                disabled={pdfPage >= pdfTotalPages}
                onClick={() => setPdfPage((p) => Math.min(pdfTotalPages, p + 1))}
              >
                <ChevronRight size={13} />
              </button>
            </div>
          )}

          <span>
            Press <span className="br-kbd">Space</span> or <span className="br-kbd">Esc</span> to close
          </span>
        </div>
      </div>
    </div>
  );
}
