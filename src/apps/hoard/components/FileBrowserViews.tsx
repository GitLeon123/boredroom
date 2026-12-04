import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  Eye,
  Film,
  Music,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';
import {
  cleanDisplayName,
  formatBytes,
  formatRelativeDate,
  humanKindLabel,
  isImageMime,
  type FileMeta,
} from '@/core';
import { AppIcon } from '@/components';
import { useWorkspace } from '@/storage';
import { isAudioFile, isPdfFile, isVideoFile, type HoardSortDir, type HoardSortKey } from '../utils';

export interface FileBrowserViewsProps {
  files: FileMeta[];
  viewMode: 'grid' | 'list';
  selectedIds: Set<string>;
  focusedId: string | null;
  sortKey: HoardSortKey;
  sortDir: HoardSortDir;
  inTrash: boolean;
  onSortColumn: (key: HoardSortKey) => void;
  onSelectFile: (file: FileMeta, e: React.MouseEvent) => void;
  onToggleCheckbox: (fileId: string, e: React.MouseEvent) => void;
  onOpenFile: (file: FileMeta) => void;
  onQuickLook: (file: FileMeta) => void;
  onContextMenu: (file: FileMeta, e: React.MouseEvent) => void;
  onToggleStar: (file: FileMeta) => void;
  onDownload: (file: FileMeta) => void;
  onTrashOrDelete: (file: FileMeta) => void;
  onRestore: (file: FileMeta) => void;
  onSelectAllToggle: () => void;
}

/**
 * Manages live Object URLs for uploaded images and lazy-generates PDF page-1 thumbnails
 * cached back to IndexedDB via drive.setThumbnail(). Revokes all Object URLs cleanly.
 */
function useLiveThumbnails(files: readonly FileMeta[]): Map<string, string> {
  const { drive } = useWorkspace();
  const [urls, setUrls] = useState<Map<string, string>>(() => new Map());
  const objectUrlsRef = useRef<Map<string, string>>(new Map());
  const pdfQueueRef = useRef<Set<string>>(new Set());

  // Sync image object URLs for currently displayed image blobs
  useEffect(() => {
    let cancelled = false;
    const neededImageIds = new Set<string>();
    const imageFiles = files.filter((f) => f.storageKind === 'blob' && isImageMime(f.mimeType));
    for (const f of imageFiles) neededImageIds.add(f.id);

    // Revoke stale image URLs no longer in view
    for (const [id, url] of Array.from(objectUrlsRef.current.entries())) {
      if (!neededImageIds.has(id)) {
        URL.revokeObjectURL(url);
        objectUrlsRef.current.delete(id);
      }
    }

    const loadMissingImages = async () => {
      let changed = false;
      for (const f of imageFiles) {
        if (cancelled) return;
        if (objectUrlsRef.current.has(f.id)) continue;
        const blob = await drive.getBlob(f.id);
        if (cancelled || !blob) continue;
        const url = URL.createObjectURL(blob);
        objectUrlsRef.current.set(f.id, url);
        changed = true;
      }
      if (!cancelled && changed) {
        setUrls((prev) => {
          const next = new Map(prev);
          for (const [id, u] of objectUrlsRef.current.entries()) {
            next.set(id, u);
          }
          return next;
        });
      }
    };

    void loadMissingImages();

    return () => {
      cancelled = true;
    };
  }, [drive, files]);

  // Revoke all object URLs on unmount
  useEffect(() => {
    const ref = objectUrlsRef.current;
    return () => {
      for (const url of ref.values()) {
        URL.revokeObjectURL(url);
      }
      ref.clear();
    };
  }, []);

  // Lazy-generate PDF page-1 thumbnails if not cached yet
  useEffect(() => {
    let cancelled = false;
    const missingPdfs = files.filter(
      (f) =>
        isPdfFile(f) &&
        f.storageKind === 'blob' &&
        !f.thumbnailDataUrl &&
        !pdfQueueRef.current.has(f.id),
    );
    if (missingPdfs.length === 0) return;

    const run = async () => {
      const { loadPdfDocument, renderPdfThumbnailDataUrl } = await import('@/engines/pdf');
      for (const pdfFile of missingPdfs) {
        if (cancelled) return;
        pdfQueueRef.current.add(pdfFile.id);
        try {
          const bytes = await drive.getBlobBytes(pdfFile.id);
          if (!bytes || cancelled) continue;
          const doc = await loadPdfDocument(bytes);
          try {
            const dataUrl = await renderPdfThumbnailDataUrl(doc, 1, 220);
            if (dataUrl && !cancelled) {
              setUrls((prev) => {
                const next = new Map(prev);
                next.set(pdfFile.id, dataUrl);
                return next;
              });
              await drive.setThumbnail(pdfFile.id, dataUrl);
            }
          } finally {
            await doc.loadingTask.destroy().catch(() => {});
          }
        } catch {
          // Ignore encrypted/corrupt PDF thumbnail errors quietly
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [drive, files]);

  return urls;
}

export function FileBrowserViews({
  files,
  viewMode,
  selectedIds,
  focusedId,
  sortKey,
  sortDir,
  inTrash,
  onSortColumn,
  onSelectFile,
  onToggleCheckbox,
  onOpenFile,
  onQuickLook,
  onContextMenu,
  onToggleStar,
  onDownload,
  onTrashOrDelete,
  onRestore,
  onSelectAllToggle,
}: FileBrowserViewsProps) {
  const liveThumbs = useLiveThumbnails(files);

  const handleDragStart = (e: React.DragEvent, file: FileMeta) => {
    const ids = selectedIds.has(file.id) ? Array.from(selectedIds) : [file.id];
    e.dataTransfer.setData('application/x-hoard-file-ids', JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };

  if (viewMode === 'list') {
    const allSelected = files.length > 0 && files.every((f) => selectedIds.has(f.id));
    const SortIcon = sortDir === 'asc' ? ArrowUp : ArrowDown;

    return (
      <div className="hrd-list-wrap">
        <table className="hrd-list-table">
          <thead>
            <tr>
              <th style={{ width: 36 }}>
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onSelectAllToggle}
                  aria-label="Select all files"
                />
              </th>
              <th>
                <button
                  type="button"
                  className="hrd-list-th-btn"
                  onClick={() => onSortColumn('name')}
                >
                  Name {sortKey === 'name' && <SortIcon size={12} />}
                </button>
              </th>
              <th>
                <button
                  type="button"
                  className="hrd-list-th-btn"
                  onClick={() => onSortColumn('kind')}
                >
                  Kind {sortKey === 'kind' && <SortIcon size={12} />}
                </button>
              </th>
              <th>Folder</th>
              <th>
                <button
                  type="button"
                  className="hrd-list-th-btn"
                  onClick={() => onSortColumn('size')}
                >
                  Size {sortKey === 'size' && <SortIcon size={12} />}
                </button>
              </th>
              <th>
                <button
                  type="button"
                  className="hrd-list-th-btn"
                  onClick={() => onSortColumn('updatedAt')}
                >
                  Modified {sortKey === 'updatedAt' && <SortIcon size={12} />}
                </button>
              </th>
              <th style={{ width: 120, textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {files.map((file) => {
              const selected = selectedIds.has(file.id);
              const thumb = liveThumbs.get(file.id) ?? file.thumbnailDataUrl;
              const isImg = isImageMime(file.mimeType);
              return (
                <tr
                  key={file.id}
                  className="hrd-list-row"
                  data-selected={selected}
                  draggable={!inTrash}
                  onDragStart={(e) => handleDragStart(e, file)}
                  onClick={(e) => onSelectFile(file, e)}
                  onDoubleClick={() => onOpenFile(file)}
                  onContextMenu={(e) => onContextMenu(file, e)}
                >
                  <td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => {}}
                      onClick={(e) => onToggleCheckbox(file.id, e)}
                      aria-label={`Select ${cleanDisplayName(file.name)}`}
                    />
                  </td>
                  <td>
                    <div className="hrd-list-name-cell">
                      {thumb && (isImg || isPdfFile(file)) ? (
                        <img
                          src={thumb}
                          alt=""
                          className="hrd-list-thumb"
                          loading="lazy"
                        />
                      ) : (
                        <AppIcon app={file.app} size="sm" />
                      )}
                      <span className="hrd-list-name-text" title={cleanDisplayName(file.name)}>
                        {cleanDisplayName(file.name)}
                      </span>
                      {file.versionCount > 0 && (
                        <span className="hrd-ver-badge">v{file.versionCount}</span>
                      )}
                    </div>
                  </td>
                  <td className="hrd-list-muted">{humanKindLabel(file)}</td>
                  <td className="hrd-list-muted">{file.folderPath}</td>
                  <td className="hrd-list-muted br-tabular">{formatBytes(file.sizeBytes)}</td>
                  <td className="hrd-list-muted br-tabular">
                    {formatRelativeDate(file.updatedAt)}
                  </td>
                  <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                    <div className="hrd-list-actions">
                      <button
                        type="button"
                        className="br-icon-btn br-icon-btn-sm"
                        title="Quick Look (Space)"
                        onClick={() => onQuickLook(file)}
                      >
                        <Eye size={13} />
                      </button>
                      {!inTrash && (
                        <button
                          type="button"
                          className="br-icon-btn br-icon-btn-sm"
                          title={file.starred ? 'Unstar' : 'Star'}
                          onClick={() => onToggleStar(file)}
                        >
                          <Star
                            size={13}
                            fill={file.starred ? '#f59e0b' : 'none'}
                            color={file.starred ? '#f59e0b' : 'currentColor'}
                          />
                        </button>
                      )}
                      {inTrash ? (
                        <button
                          type="button"
                          className="br-icon-btn br-icon-btn-sm"
                          title="Restore"
                          onClick={() => onRestore(file)}
                        >
                          <RotateCcw size={13} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="br-icon-btn br-icon-btn-sm"
                          title="Download"
                          onClick={() => onDownload(file)}
                        >
                          <Download size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="br-icon-btn br-icon-btn-sm"
                        title={inTrash ? 'Delete permanently' : 'Move to Trash'}
                        onClick={() => onTrashOrDelete(file)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="hrd-grid">
      {files.map((file) => {
        const selected = selectedIds.has(file.id);
        const focused = focusedId === file.id;
        const thumb = liveThumbs.get(file.id) ?? file.thumbnailDataUrl;
        const isImg = isImageMime(file.mimeType);
        const isPdf = isPdfFile(file);
        const isAudio = isAudioFile(file);
        const isVideo = isVideoFile(file);

        return (
          <article
            key={file.id}
            className="hrd-card"
            data-selected={selected}
            data-focused={focused}
            data-starred={file.starred}
            draggable={!inTrash}
            onDragStart={(e) => handleDragStart(e, file)}
            onClick={(e) => onSelectFile(file, e)}
            onDoubleClick={() => onOpenFile(file)}
            onContextMenu={(e) => onContextMenu(file, e)}
          >
            <div
              className="hrd-card-thumb"
              style={{ '--card-accent': `var(--app-${file.app})` } as React.CSSProperties}
            >
              <button
                type="button"
                className="hrd-card-checkbox"
                data-checked={selected}
                aria-label={`Select ${cleanDisplayName(file.name)}`}
                onClick={(e) => onToggleCheckbox(file.id, e)}
              >
                {selected && <Check size={12} strokeWidth={3} />}
              </button>

              <div
                className="hrd-card-overlay-actions"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="hrd-card-fab"
                  title="Quick Look (Space)"
                  onClick={() => onQuickLook(file)}
                >
                  <Eye size={12} />
                </button>
                {!inTrash && (
                  <button
                    type="button"
                    className="hrd-card-fab"
                    data-starred={file.starred}
                    title={file.starred ? 'Unstar' : 'Star'}
                    onClick={() => onToggleStar(file)}
                  >
                    <Star size={12} fill={file.starred ? 'currentColor' : 'none'} />
                  </button>
                )}
              </div>

              {isImg && thumb ? (
                <img
                  src={thumb}
                  alt={cleanDisplayName(file.name)}
                  className="hrd-card-thumb-img"
                  loading="lazy"
                />
              ) : isPdf && thumb ? (
                <img
                  src={thumb}
                  alt={`${cleanDisplayName(file.name)} page 1`}
                  className="hrd-card-thumb-pdf"
                  loading="lazy"
                />
              ) : (
                <div className="hrd-card-thumb-icon-stage">
                  {isAudio ? (
                    <span className="br-app-icon-tile" data-size="lg">
                      <Music size={22} />
                    </span>
                  ) : isVideo ? (
                    <span className="br-app-icon-tile" data-size="lg">
                      <Film size={22} />
                    </span>
                  ) : (
                    <AppIcon app={file.app} size="lg" />
                  )}
                  <span className="hrd-card-kind-chip">{humanKindLabel(file)}</span>
                </div>
              )}
            </div>

            <div className="hrd-card-body">
              <div className="hrd-card-title-row">
                <div className="hrd-card-title" title={cleanDisplayName(file.name)}>
                  {cleanDisplayName(file.name)}
                </div>
                {file.versionCount > 0 && (
                  <span className="hrd-ver-badge">v{file.versionCount}</span>
                )}
              </div>

              <div className="hrd-card-meta">
                <span>
                  {formatBytes(file.sizeBytes)} · {formatRelativeDate(file.updatedAt)}
                </span>
                <span>{file.folderPath}</span>
              </div>

              {file.tags.length > 0 && (
                <div className="hrd-card-tags">
                  {file.tags.slice(0, 3).map((tag) => (
                    <span key={tag} className="hrd-tag-chip">
                      #{tag}
                    </span>
                  ))}
                  {file.tags.length > 3 && (
                    <span className="hrd-tag-chip">+{file.tags.length - 3}</span>
                  )}
                </div>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
