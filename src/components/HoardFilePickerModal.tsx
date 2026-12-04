import React, { useMemo, useRef, useState } from 'react';
import { Search, Upload } from 'lucide-react';
import {
  cleanDisplayName,
  formatBytes,
  humanKindLabel,
  inferAppFromFilename,
  inferMimeFromFilename,
  type AppId,
  type FileMeta,
} from '@/core';
import { useWorkspace } from '@/storage';
import { AppIcon } from './AppIcon';
import { Modal } from './Modal';

export interface HoardFilePickerModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (file: FileMeta) => void;
  title?: string;
  apps?: AppId[];
  mimePrefix?: string;
  allowUpload?: boolean;
  accept?: string;
}

export function HoardFilePickerModal({
  open,
  onClose,
  onSelect,
  title = 'Choose file from Hoard',
  apps,
  mimePrefix,
  allowUpload = true,
  accept,
}: HoardFilePickerModalProps) {
  const { files, drive, refreshIndex, showToast } = useWorkspace();
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return files
      .filter((f) => !f.trashed && !f.hidden)
      .filter((f) => (!apps || apps.length === 0 ? true : apps.includes(f.app)))
      .filter((f) => (!mimePrefix ? true : f.mimeType.toLowerCase().startsWith(mimePrefix.toLowerCase())))
      .filter((f) => {
        if (!q) return true;
        return (
          cleanDisplayName(f.name).toLowerCase().includes(q) ||
          f.folderPath.toLowerCase().includes(q) ||
          f.tags.some((t) => t.toLowerCase().includes(q))
        );
      });
  }, [apps, files, mimePrefix, query]);

  const selectedFile = filtered.find((f) => f.id === selectedId) ?? null;

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    const mime = picked.type || inferMimeFromFilename(picked.name);
    const inferredApp = mime === 'application/pdf' ? 'squint' : inferAppFromFilename(picked.name, mime);
    const bytes = new Uint8Array(await picked.arrayBuffer());
    const meta = await drive.createBlobFile(
      inferredApp === 'squint' ? 'squint' : 'hoard',
      picked.name,
      bytes,
      mime,
      { folderPath: mime === 'application/pdf' ? '/PDFs' : '/Uploads' },
    );
    await refreshIndex();
    showToast(`Uploaded ${picked.name} to Hoard`, { level: 'success' });
    onSelect(meta);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle="Browse local files stored in Hoard or upload from your device."
      size="md"
      footer={
        <>
          {allowUpload && (
            <>
              <input
                ref={uploadInputRef}
                type="file"
                accept={accept}
                style={{ display: 'none' }}
                onChange={(e) => void handleUpload(e)}
              />
              <button
                type="button"
                className="br-btn br-btn-subtle"
                style={{ marginRight: 'auto' }}
                onClick={() => uploadInputRef.current?.click()}
              >
                <Upload size={14} /> Upload from Computer…
              </button>
            </>
          )}
          <button type="button" className="br-btn br-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="br-btn br-btn-primary"
            disabled={!selectedFile}
            onClick={() => {
              if (!selectedFile) return;
              onSelect(selectedFile);
              onClose();
            }}
          >
            Select File
          </button>
        </>
      }
    >
      <div className="br-picker-search">
        <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        <input
          type="text"
          className="br-input"
          placeholder="Filter files by name, folder, or tag…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
      </div>

      {filtered.length === 0 ? (
        <div className="br-recent-empty">
          No matching files in Hoard yet. Upload one from your computer or load sample files.
        </div>
      ) : (
        <div className="br-picker-list">
          {filtered.map((file) => (
            <button
              key={file.id}
              type="button"
              className="br-picker-row"
              data-selected={file.id === selectedId}
              onClick={() => setSelectedId(file.id)}
              onDoubleClick={() => {
                onSelect(file);
                onClose();
              }}
            >
              <div className="br-picker-row-main">
                <AppIcon app={file.app} size="sm" />
                <div style={{ minWidth: 0 }}>
                  <div className="br-picker-row-title">{cleanDisplayName(file.name)}</div>
                  <div className="br-picker-row-meta">
                    {humanKindLabel(file)} · {file.folderPath}
                  </div>
                </div>
              </div>
              <span className="br-picker-row-meta br-tabular">{formatBytes(file.sizeBytes)}</span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
