import { useEffect, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  FolderOpen,
  History,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  APP_REGISTRY,
  cleanDisplayName,
  formatBytes,
  formatRelativeDate,
  humanKindLabel,
  isImageMime,
  type FileMeta,
} from '@/core';
import { AppIcon } from '@/components';
import { useWorkspace } from '@/storage';
import {
  buildRichDocPreview,
  hasFinalNamingSyndrome,
  isPdfFile,
  type FolderTreeNode,
  type RichDocPreview,
} from '../utils';

export interface FileInspectorProps {
  file: FileMeta;
  flatFolders: FolderTreeNode[];
  focusRenameTick: number;
  onClose: () => void;
  onOpen: (file: FileMeta) => void;
  onOpenNewTab: (file: FileMeta) => void;
  onQuickLook: (file: FileMeta) => void;
  onOpenVersions: (file: FileMeta) => void;
  onSaveSnapshot: (file: FileMeta) => Promise<void>;
  onRename: (fileId: string, nextName: string) => Promise<void>;
  onMove: (fileId: string, folderPath: string) => Promise<void>;
  onToggleStar: (file: FileMeta) => Promise<void>;
  onSetTags: (fileId: string, tags: string[]) => Promise<void>;
  onDownload: (file: FileMeta) => Promise<void>;
  onTrashOrDelete: (file: FileMeta) => Promise<void>;
  onRestore: (file: FileMeta) => Promise<void>;
}

export function FileInspector({
  file,
  flatFolders,
  focusRenameTick,
  onClose,
  onOpen,
  onOpenNewTab,
  onQuickLook,
  onOpenVersions,
  onSaveSnapshot,
  onRename,
  onMove,
  onToggleStar,
  onSetTags,
  onDownload,
  onTrashOrDelete,
  onRestore,
}: FileInspectorProps) {
  const { drive, settings } = useWorkspace();
  const [nameInput, setNameInput] = useState(() => cleanDisplayName(file.name));
  const [tagInput, setTagInput] = useState('');
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [docPreview, setDocPreview] = useState<RichDocPreview | null>(null);
  const [textSnippet, setTextSnippet] = useState<string | null>(null);
  const renameRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setNameInput(cleanDisplayName(file.name));
  }, [file.id, file.name]);

  useEffect(() => {
    if (focusRenameTick > 0) {
      renameRef.current?.focus();
      renameRef.current?.select();
    }
  }, [focusRenameTick]);

  // Load live preview for inspector
  useEffect(() => {
    let cancelled = false;
    let createdObjUrl: string | null = null;
    setImgUrl(null);
    setDocPreview(null);
    setTextSnippet(null);

    const load = async () => {
      if (file.storageKind === 'blob') {
        if (isImageMime(file.mimeType)) {
          const blob = await drive.getBlob(file.id);
          if (!cancelled && blob) {
            createdObjUrl = URL.createObjectURL(blob);
            setImgUrl(createdObjUrl);
          }
          return;
        }
        if (file.mimeType.startsWith('text/') || file.mimeType === 'application/json') {
          const bytes = await drive.getBlobBytes(file.id);
          if (!cancelled && bytes) {
            const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 1200));
            setTextSnippet(text.slice(0, 420));
          }
        }
        return;
      }

      const data = await drive.getDocument(file.id);
      if (!cancelled && data) {
        setDocPreview(buildRichDocPreview(file, data));
      }
    };

    void load();
    return () => {
      cancelled = true;
      if (createdObjUrl) URL.revokeObjectURL(createdObjUrl);
    };
  }, [drive, file]);

  const showFinalNudge =
    settings.humor === 'full' &&
    hasFinalNamingSyndrome(nameInput) &&
    nameInput.trim().length > 0;

  const commitRename = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed === cleanDisplayName(file.name)) return;
    await onRename(file.id, trimmed);
  };

  const handleAddTag = async () => {
    const raw = tagInput.replace(/^#+/, '').trim().toLowerCase();
    setTagInput('');
    if (!raw || file.tags.includes(raw)) return;
    await onSetTags(file.id, [...file.tags, raw]);
  };

  const handleRemoveTag = async (tag: string) => {
    await onSetTags(
      file.id,
      file.tags.filter((t) => t !== tag),
    );
  };

  const createdShort = new Date(file.createdAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <aside className="hrd-inspector" aria-label="File inspector">
      <div className="hrd-inspector-header">
        <div className="hrd-inspector-head-title">
          <AppIcon app={file.app} size="xs" />
          <span>{humanKindLabel(file)}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {file.app !== 'hoard' && !file.trashed && (
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              title="Open in new tab"
              onClick={() => onOpenNewTab(file)}
            >
              <ExternalLink size={13} />
            </button>
          )}
          {!file.trashed && (
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              title={file.starred ? 'Unstar' : 'Star'}
              onClick={() => void onToggleStar(file)}
            >
              <Star
                size={13}
                fill={file.starred ? '#f59e0b' : 'none'}
                color={file.starred ? '#f59e0b' : 'currentColor'}
              />
            </button>
          )}
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            onClick={onClose}
            aria-label="Close inspector"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="hrd-inspector-body">
        {/* Live Preview Box */}
        <div
          className="hrd-inspector-preview"
          role="button"
          tabIndex={0}
          title="Click for Quick Look (Space)"
          onClick={() => onQuickLook(file)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onQuickLook(file);
            }
          }}
        >
          {imgUrl ? (
            <img src={imgUrl} alt={cleanDisplayName(file.name)} />
          ) : isPdfFile(file) && file.thumbnailDataUrl ? (
            <img
              src={file.thumbnailDataUrl}
              alt={`${cleanDisplayName(file.name)} preview`}
              style={{ background: '#ffffff' }}
            />
          ) : docPreview ? (
            <div className="hrd-inspector-doc-preview">
              <div className="hrd-inspector-doc-title">{docPreview.headline}</div>
              {docPreview.subline && (
                <div className="hrd-inspector-doc-sub">{docPreview.subline}</div>
              )}
              {docPreview.excerptLines.length > 0 && (
                <div className="hrd-inspector-doc-lines">
                  {docPreview.excerptLines.slice(0, 5).map((line, i) => (
                    <div key={i} className="hrd-inspector-doc-line">
                      {line}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : textSnippet ? (
            <pre
              className="hrd-inspector-doc-preview br-mono"
              style={{ fontSize: 11, margin: 0, whiteSpace: 'pre-wrap', maxHeight: 150, overflow: 'hidden' }}
            >
              {textSnippet}
            </pre>
          ) : (
            <div style={{ padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <AppIcon app={file.app} size="lg" />
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Click to preview</span>
            </div>
          )}
        </div>

        {/* Primary Actions */}
        <div className="hrd-inspector-actions">
          {file.trashed ? (
            <button
              type="button"
              className="br-btn br-btn-primary br-btn-sm"
              style={{ flex: 1 }}
              onClick={() => void onRestore(file)}
            >
              <RotateCcw size={13} /> Restore
            </button>
          ) : (
            <button
              type="button"
              className="br-btn br-btn-primary br-btn-sm"
              style={{ flex: 1 }}
              onClick={() => onOpen(file)}
            >
              <FolderOpen size={13} />
              {file.app === 'hoard' ? 'Quick Look' : `Open in ${APP_REGISTRY[file.app].name}`}
            </button>
          )}
          <button
            type="button"
            className="br-btn br-btn-subtle br-btn-sm"
            onClick={() => onQuickLook(file)}
            title="Quick Look (Space)"
          >
            <Eye size={13} />
          </button>
          <button
            type="button"
            className="br-btn br-btn-subtle br-btn-sm"
            onClick={() => void onDownload(file)}
            title="Download file"
          >
            <Download size={13} />
          </button>
          <button
            type="button"
            className="br-btn br-btn-danger br-btn-sm"
            onClick={() => void onTrashOrDelete(file)}
            title={file.trashed ? 'Delete permanently' : 'Move to Trash'}
          >
            <Trash2 size={13} />
          </button>
        </div>

        {/* Rename */}
        {!file.trashed && (
          <div className="hrd-inspector-section">
            <label className="hrd-inspector-label" htmlFor="hrd-rename-input">
              Name
            </label>
            <form
              className="hrd-rename-row"
              onSubmit={(e) => {
                e.preventDefault();
                void commitRename();
              }}
            >
              <input
                id="hrd-rename-input"
                ref={renameRef}
                type="text"
                className="br-input br-input-sm"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
              />
              <button
                type="submit"
                className="br-btn br-btn-subtle br-btn-sm"
                disabled={!nameInput.trim() || nameInput.trim() === cleanDisplayName(file.name)}
              >
                <Save size={12} /> Save
              </button>
            </form>

            {showFinalNudge && (
              <div className="hrd-final-nudge">
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6 }}>
                  <Sparkles size={14} style={{ flexShrink: 0, color: 'var(--warning)', marginTop: 2 }} />
                  <span>
                    Hoard tracks versions automatically — want to save a named snapshot instead of{' '}
                    <code className="br-mono">_FINAL_v3</code>?
                  </span>
                </div>
                <button
                  type="button"
                  className="br-btn br-btn-xs"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => void onSaveSnapshot(file)}
                >
                  <History size={12} /> Save Named Snapshot
                </button>
              </div>
            )}
          </div>
        )}

        {/* Folder Mover */}
        {!file.trashed && (
          <div className="hrd-inspector-section">
            <label className="hrd-inspector-label" htmlFor="hrd-folder-select">
              Location
            </label>
            <select
              id="hrd-folder-select"
              className="br-select br-input-sm"
              value={file.folderPath}
              onChange={(e) => void onMove(file.id, e.target.value)}
            >
              <option value="/">/ (Drive Root)</option>
              {flatFolders.map((f) => (
                <option key={f.path} value={f.path}>
                  {'  '.repeat(f.depth)}
                  {f.path}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Metadata Grid */}
        <div className="hrd-inspector-section">
          <div className="hrd-inspector-label">Information</div>
          <div className="hrd-meta-grid">
            <div className="hrd-meta-cell">
              <span className="hrd-meta-key">Size</span>
              <span className="hrd-meta-val">{formatBytes(file.sizeBytes)}</span>
            </div>
            <div className="hrd-meta-cell">
              <span className="hrd-meta-key">Versions</span>
              <span className="hrd-meta-val">{file.versionCount} saved</span>
            </div>
            <div className="hrd-meta-cell">
              <span className="hrd-meta-key">Created</span>
              <span className="hrd-meta-val">{createdShort}</span>
            </div>
            <div className="hrd-meta-cell">
              <span className="hrd-meta-key">Updated</span>
              <span className="hrd-meta-val">{formatRelativeDate(file.updatedAt)}</span>
            </div>
            <div className="hrd-meta-cell" style={{ gridColumn: '1 / -1' }}>
              <span className="hrd-meta-key">MIME Type</span>
              <span className="hrd-meta-val br-mono" style={{ fontSize: 11 }} title={file.mimeType}>
                {file.mimeType}
              </span>
            </div>
          </div>
        </div>

        {/* Tags */}
        <div className="hrd-inspector-section">
          <div className="hrd-inspector-label">Tags</div>
          {file.tags.length > 0 && (
            <div className="hrd-tags-wrap">
              {file.tags.map((tag) => (
                <span key={tag} className="hrd-tag-removable">
                  #{tag}
                  <button
                    type="button"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() => void handleRemoveTag(tag)}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <form
            className="hrd-rename-row"
            onSubmit={(e) => {
              e.preventDefault();
              void handleAddTag();
            }}
          >
            <input
              type="text"
              className="br-input br-input-sm"
              placeholder="Add tag…"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === ',') {
                  e.preventDefault();
                  void handleAddTag();
                }
              }}
            />
            <button type="submit" className="br-btn br-btn-subtle br-btn-sm" disabled={!tagInput.trim()}>
              <Plus size={12} />
            </button>
          </form>
        </div>

        {/* Version History Launcher */}
        <div className="hrd-inspector-section">
          <div className="hrd-inspector-label">Version History</div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="br-btn br-btn-subtle br-btn-sm"
              style={{ flex: 1 }}
              onClick={() => onOpenVersions(file)}
            >
              <History size={13} /> Inspect & Diff ({file.versionCount})
            </button>
            <button
              type="button"
              className="br-btn br-btn-sm"
              onClick={() => void onSaveSnapshot(file)}
              title="Save a quick checkpoint"
            >
              <Save size={13} />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
