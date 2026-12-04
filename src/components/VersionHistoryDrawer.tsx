import { useCallback, useEffect, useState } from 'react';
import { GitCompare, History, RotateCcw, Save, X } from 'lucide-react';
import { formatBytes, formatRelativeDate, type FileVersionSnapshot } from '@/core';
import { useWorkspace } from '@/storage';

export interface VersionHistoryDrawerProps {
  open: boolean;
  fileId: string | null;
  onClose: () => void;
  onRestored?: () => void;
}

function summarizePayloadLines(payload: unknown): string[] {
  if (payload instanceof ArrayBuffer || payload instanceof Uint8Array) {
    return [`[Binary snapshot — ${payload.byteLength} bytes]`];
  }
  try {
    return JSON.stringify(payload, null, 2).split('\n');
  } catch {
    return [String(payload)];
  }
}

function computeSimpleDiff(snapshotPayload: unknown, currentPayload: unknown): { type: 'same' | 'add' | 'del'; line: string }[] {
  const oldLines = summarizePayloadLines(snapshotPayload);
  const newLines = summarizePayloadLines(currentPayload);
  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);
  const out: { type: 'same' | 'add' | 'del'; line: string }[] = [];

  for (const line of oldLines) {
    if (!newSet.has(line)) {
      out.push({ type: 'del', line: `- ${line}` });
    }
  }
  for (const line of newLines) {
    if (!oldSet.has(line)) {
      out.push({ type: 'add', line: `+ ${line}` });
    }
  }

  if (out.length === 0) {
    return [{ type: 'same', line: 'Identical to the current version.' }];
  }
  return out.slice(0, 80);
}

export function VersionHistoryDrawer({
  open,
  fileId,
  onClose,
  onRestored,
}: VersionHistoryDrawerProps) {
  const { drive, refreshIndex, showToast } = useWorkspace();
  const [versions, setVersions] = useState<FileVersionSnapshot[]>([]);
  const [label, setLabel] = useState('');
  const [comparingId, setComparingId] = useState<string | null>(null);
  const [currentPayload, setCurrentPayload] = useState<unknown>(null);

  const loadVersions = useCallback(async () => {
    if (!fileId) return;
    const [list, doc] = await Promise.all([
      drive.listVersions(fileId),
      drive.getDocument(fileId),
    ]);
    setVersions(list);
    setCurrentPayload(doc);
  }, [drive, fileId]);

  useEffect(() => {
    if (open && fileId) {
      void loadVersions();
    }
  }, [open, fileId, loadVersions]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !fileId) return null;

  const handleSaveSnapshot = async () => {
    const snap = await drive.createSnapshot(fileId, label || 'Manual snapshot');
    if (snap) {
      setLabel('');
      await refreshIndex();
      await loadVersions();
      showToast(`Saved snapshot "${snap.label}"`, {
        level: 'success',
        quip: 'No need for _FINAL_v4_ACTUALLY_FINAL anymore.',
      });
    }
  };

  const handleRestore = async (snap: FileVersionSnapshot) => {
    const ok = await drive.restoreVersion(fileId, snap.id);
    if (ok) {
      await refreshIndex();
      await loadVersions();
      onRestored?.();
      showToast(`Restored "${snap.label}"`, {
        level: 'success',
        quip: 'Your previous draft was auto-backed up just in case.',
      });
    }
  };

  return (
    <div
      className="br-drawer-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="br-drawer" aria-label="Version History">
        <div className="br-drawer-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={16} style={{ color: 'var(--accent)' }} />
            <strong>Version History</strong>
            <span className="br-pill br-tabular">{versions.length}</span>
          </div>
          <button type="button" className="br-icon-btn" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="br-drawer-body">
          <form
            className="br-version-form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveSnapshot();
            }}
          >
            <input
              type="text"
              className="br-input br-input-sm"
              placeholder="Snapshot label (e.g., Before exec review)…"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <button type="submit" className="br-btn br-btn-primary br-btn-sm">
              <Save size={13} /> Save
            </button>
          </form>

          {versions.length === 0 ? (
            <div className="br-recent-empty">
              No snapshots saved yet. Save a checkpoint anytime — up to 30 versions are retained locally.
            </div>
          ) : (
            versions.map((snap) => {
              const isComparing = comparingId === snap.id;
              const diffLines = isComparing ? computeSimpleDiff(snap.payload, currentPayload) : [];
              return (
                <div key={snap.id} className="br-version-item">
                  <div className="br-version-item-top">
                    <div className="br-version-label">{snap.label}</div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="br-btn br-btn-ghost br-btn-xs"
                        data-active={isComparing}
                        onClick={() => setComparingId(isComparing ? null : snap.id)}
                        title="Compare against current"
                      >
                        <GitCompare size={12} /> Diff
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        onClick={() => void handleRestore(snap)}
                      >
                        <RotateCcw size={12} /> Restore
                      </button>
                    </div>
                  </div>
                  <div className="br-version-meta br-tabular">
                    {formatRelativeDate(snap.createdAt)} · {formatBytes(snap.sizeBytes)}
                  </div>
                  {isComparing && (
                    <div className="br-version-diff">
                      {diffLines.map((row, idx) => (
                        <div
                          key={idx}
                          className={
                            row.type === 'add'
                              ? 'br-diff-add'
                              : row.type === 'del'
                                ? 'br-diff-del'
                                : undefined
                          }
                        >
                          {row.line}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
