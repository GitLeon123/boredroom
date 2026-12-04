import React, { useState } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Pencil,
  Plus,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { APP_ORDER, APP_REGISTRY, formatBytes, type AppId } from '@/core';
import type { StorageStats } from '@/storage';
import type { FolderTreeNode, HoardLocation } from '../utils';

export interface FolderSidebarProps {
  location: HoardLocation;
  onSelectLocation: (loc: HoardLocation) => void;
  folderTree: FolderTreeNode[];
  counts: {
    recents: number;
    all: number;
    starred: number;
    trash: number;
  };
  stats: StorageStats;
  onCreateFolder: (parentPath: string, name: string) => Promise<void>;
  onRenameFolder: (oldPath: string, newName: string) => Promise<void>;
  onDeleteFolder: (path: string) => Promise<void>;
  onDropFilesToFolder: (fileIds: string[], targetFolder: string) => Promise<void>;
  onDropFilesToTrash: (fileIds: string[]) => Promise<void>;
  onBackupWorkspace: () => Promise<void>;
  onRestoreBackupClick: () => void;
  creatingFolderSignal?: number;
}

export function FolderSidebar({
  location,
  onSelectLocation,
  folderTree,
  counts,
  stats,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onDropFilesToFolder,
  onDropFilesToTrash,
  onBackupWorkspace,
  onRestoreBackupClick,
  creatingFolderSignal,
}: FolderSidebarProps) {
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(['/Documents', '/Spreadsheets', '/Presentations', '/PDFs', '/Uploads']),
  );
  const [creatingUnder, setCreatingUnder] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [hoveredApp, setHoveredApp] = useState<AppId | null>(null);

  React.useEffect(() => {
    if (creatingFolderSignal && creatingFolderSignal > 0) {
      const parent = location.kind === 'folder' ? location.path : '/';
      if (parent !== '/') {
        setExpanded((prev) => new Set(prev).add(parent));
      }
      setCreatingUnder(parent);
      setNewFolderName('');
    }
  }, [creatingFolderSignal, location]);

  const toggleExpand = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const commitCreate = async () => {
    const trimmed = newFolderName.trim().replace(/[/\\]/g, '');
    const parent = creatingUnder ?? '/';
    setCreatingUnder(null);
    setNewFolderName('');
    if (!trimmed) return;
    await onCreateFolder(parent, trimmed);
    if (parent !== '/') {
      setExpanded((prev) => new Set(prev).add(parent));
    }
  };

  const commitRename = async () => {
    const trimmed = renameValue.trim().replace(/[/\\]/g, '');
    const oldPath = renamingPath;
    setRenamingPath(null);
    setRenameValue('');
    if (!oldPath || !trimmed) return;
    await onRenameFolder(oldPath, trimmed);
  };

  const parseDraggedIds = (e: React.DragEvent): string[] => {
    const raw = e.dataTransfer.getData('application/x-hoard-file-ids');
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  };

  const handleFolderDragOver = (e: React.DragEvent, targetKey: string) => {
    if (!e.dataTransfer.types.includes('application/x-hoard-file-ids')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropTarget !== targetKey) setDropTarget(targetKey);
  };

  const handleFolderDrop = async (e: React.DragEvent, targetFolder: string) => {
    const ids = parseDraggedIds(e);
    setDropTarget(null);
    if (ids.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    await onDropFilesToFolder(ids, targetFolder);
  };

  const handleTrashDrop = async (e: React.DragEvent) => {
    const ids = parseDraggedIds(e);
    setDropTarget(null);
    if (ids.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    await onDropFilesToTrash(ids);
  };

  const renderFolderNode = (node: FolderTreeNode): React.ReactNode => {
    const isActive = location.kind === 'folder' && location.path === node.path;
    const isExpanded = expanded.has(node.path);
    const hasChildren = node.children.length > 0;
    const isRenaming = renamingPath === node.path;
    const isCreatingChild = creatingUnder === node.path;
    const indentPx = 6 + node.depth * 14;

    return (
      <div key={node.path}>
        {isRenaming ? (
          <form
            className="hrd-inline-folder-form"
            style={{ paddingLeft: indentPx }}
            onSubmit={(e) => {
              e.preventDefault();
              void commitRename();
            }}
          >
            <input
              type="text"
              className="hrd-inline-folder-input"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setRenamingPath(null);
                }
              }}
              autoFocus
            />
            <button type="submit" className="hrd-folder-mini-btn" title="Save">
              <Check size={12} />
            </button>
            <button
              type="button"
              className="hrd-folder-mini-btn"
              title="Cancel"
              onClick={() => setRenamingPath(null)}
            >
              <X size={12} />
            </button>
          </form>
        ) : (
          <div
            className="hrd-folder-row"
            style={{ paddingLeft: indentPx }}
            data-active={isActive}
            data-drop-target={dropTarget === node.path}
            onDragOver={(e) => handleFolderDragOver(e, node.path)}
            onDragLeave={() => {
              if (dropTarget === node.path) setDropTarget(null);
            }}
            onDrop={(e) => void handleFolderDrop(e, node.path)}
          >
            <button
              type="button"
              className="hrd-folder-chevron"
              style={{ visibility: hasChildren ? 'visible' : 'hidden' }}
              onClick={(e) => {
                e.stopPropagation();
                toggleExpand(node.path);
              }}
              aria-label={isExpanded ? 'Collapse folder' : 'Expand folder'}
            >
              {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>

            <button
              type="button"
              className="hrd-folder-select"
              onClick={() => onSelectLocation({ kind: 'folder', path: node.path })}
              onDoubleClick={() => {
                setRenamingPath(node.path);
                setRenameValue(node.name);
              }}
            >
              {isActive || (hasChildren && isExpanded) ? (
                <FolderOpen size={14} style={{ flexShrink: 0, color: 'var(--accent)' }} />
              ) : (
                <Folder size={14} style={{ flexShrink: 0, opacity: 0.78 }} />
              )}
              <span className="hrd-nav-label">{node.name}</span>
            </button>

            {node.totalCount > 0 && (
              <span className="hrd-nav-count hrd-folder-count-hide">{node.totalCount}</span>
            )}

            <div className="hrd-folder-actions">
              <button
                type="button"
                className="hrd-folder-mini-btn"
                title="New subfolder"
                aria-label={`New subfolder in ${node.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => new Set(prev).add(node.path));
                  setCreatingUnder(node.path);
                  setNewFolderName('');
                }}
              >
                <FolderPlus size={12} />
              </button>
              <button
                type="button"
                className="hrd-folder-mini-btn"
                title="Rename folder"
                aria-label={`Rename ${node.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setRenamingPath(node.path);
                  setRenameValue(node.name);
                }}
              >
                <Pencil size={11} />
              </button>
              <button
                type="button"
                className="hrd-folder-mini-btn"
                data-danger="true"
                title="Delete folder (files move to parent)"
                aria-label={`Delete ${node.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  void onDeleteFolder(node.path);
                }}
              >
                <Trash2 size={11} />
              </button>
            </div>
          </div>
        )}

        {isCreatingChild && (
          <form
            className="hrd-inline-folder-form"
            style={{ paddingLeft: indentPx + 18 }}
            onSubmit={(e) => {
              e.preventDefault();
              void commitCreate();
            }}
          >
            <input
              type="text"
              className="hrd-inline-folder-input"
              placeholder="Subfolder name…"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setCreatingUnder(null);
                }
              }}
              autoFocus
            />
            <button type="submit" className="hrd-folder-mini-btn" title="Create">
              <Check size={12} />
            </button>
            <button
              type="button"
              className="hrd-folder-mini-btn"
              title="Cancel"
              onClick={() => setCreatingUnder(null)}
            >
              <X size={12} />
            </button>
          </form>
        )}

        {hasChildren && isExpanded && node.children.map((child) => renderFolderNode(child))}
      </div>
    );
  };

  // Segmented storage breakdown entries
  const storageSegments = APP_ORDER.map((appId) => ({
    appId,
    meta: APP_REGISTRY[appId],
    bytes: stats.byApp[appId]?.bytes ?? 0,
    count: stats.byApp[appId]?.count ?? 0,
  })).filter((s) => s.bytes > 0);

  const hoveredSeg = hoveredApp
    ? storageSegments.find((s) => s.appId === hoveredApp) ?? null
    : null;

  return (
    <aside className="hrd-sidebar" aria-label="Hoard locations and folders">
      <div className="hrd-sidebar-scroll">
        {/* Locations */}
        <div>
          <div className="hrd-nav-section-head">
            <span>Locations</span>
          </div>
          <div className="hrd-nav-list">
            <button
              type="button"
              className="hrd-nav-item"
              data-active={location.kind === 'recents'}
              onClick={() => onSelectLocation({ kind: 'recents' })}
            >
              <span className="hrd-nav-item-left">
                <Clock size={14} />
                <span className="hrd-nav-label">Recents</span>
              </span>
              {counts.recents > 0 && <span className="hrd-nav-count">{counts.recents}</span>}
            </button>

            <button
              type="button"
              className="hrd-nav-item"
              data-active={location.kind === 'all'}
              onClick={() => onSelectLocation({ kind: 'all' })}
            >
              <span className="hrd-nav-item-left">
                <HardDrive size={14} />
                <span className="hrd-nav-label">All Files</span>
              </span>
              {counts.all > 0 && <span className="hrd-nav-count">{counts.all}</span>}
            </button>

            <button
              type="button"
              className="hrd-nav-item"
              data-active={location.kind === 'starred'}
              onClick={() => onSelectLocation({ kind: 'starred' })}
            >
              <span className="hrd-nav-item-left">
                <Star size={14} />
                <span className="hrd-nav-label">Starred</span>
              </span>
              {counts.starred > 0 && <span className="hrd-nav-count">{counts.starred}</span>}
            </button>

            <button
              type="button"
              className="hrd-nav-item"
              data-active={location.kind === 'trash'}
              data-trash-drop={dropTarget === '__trash__'}
              onClick={() => onSelectLocation({ kind: 'trash' })}
              onDragOver={(e) => handleFolderDragOver(e, '__trash__')}
              onDragLeave={() => {
                if (dropTarget === '__trash__') setDropTarget(null);
              }}
              onDrop={(e) => void handleTrashDrop(e)}
            >
              <span className="hrd-nav-item-left">
                <Trash2 size={14} />
                <span className="hrd-nav-label">Trash</span>
              </span>
              {counts.trash > 0 && <span className="hrd-nav-badge-trash">{counts.trash}</span>}
            </button>
          </div>
        </div>

        {/* True Nested Folder Tree */}
        <div>
          <div className="hrd-nav-section-head">
            <span>Folders</span>
            <button
              type="button"
              className="hrd-folder-mini-btn"
              title="New Folder"
              aria-label="New Folder"
              onClick={() => {
                setCreatingUnder('/');
                setNewFolderName('');
              }}
            >
              <Plus size={13} />
            </button>
          </div>

          {creatingUnder === '/' && (
            <form
              className="hrd-inline-folder-form"
              onSubmit={(e) => {
                e.preventDefault();
                void commitCreate();
              }}
            >
              <input
                type="text"
                className="hrd-inline-folder-input"
                placeholder="New folder name…"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setCreatingUnder(null);
                  }
                }}
                autoFocus
              />
              <button type="submit" className="hrd-folder-mini-btn" title="Create">
                <Check size={12} />
              </button>
              <button
                type="button"
                className="hrd-folder-mini-btn"
                title="Cancel"
                onClick={() => setCreatingUnder(null)}
              >
                <X size={12} />
              </button>
            </form>
          )}

          <div className="hrd-nav-list">
            {folderTree.map((node) => renderFolderNode(node))}
          </div>
        </div>
      </div>

      {/* Segmented Storage Breakdown Bar + Quick Backup/Restore */}
      <div className="hrd-storage-foot">
        <div className="hrd-storage-top">
          <span className="hrd-storage-title">Local Drive</span>
          <span className="hrd-storage-bytes">{formatBytes(stats.totalBytes)}</span>
        </div>

        <div
          className="hrd-storage-bar"
          role="img"
          aria-label={`Storage usage: ${formatBytes(stats.totalBytes)} across ${stats.fileCount} files`}
          onMouseLeave={() => setHoveredApp(null)}
        >
          {storageSegments.map((seg) => {
            const pct = stats.totalBytes > 0 ? Math.max(4, (seg.bytes / stats.totalBytes) * 100) : 0;
            return (
              <div
                key={seg.appId}
                className="hrd-storage-seg"
                style={{
                  width: `${pct}%`,
                  background: `var(--app-${seg.appId})`,
                }}
                title={`${seg.meta.name}: ${formatBytes(seg.bytes)} (${seg.count} file${seg.count === 1 ? '' : 's'})`}
                onMouseEnter={() => setHoveredApp(seg.appId)}
              />
            );
          })}
        </div>

        <div className="hrd-storage-hover-info">
          {hoveredSeg ? (
            <>
              <span
                className="hrd-storage-dot"
                style={{ background: `var(--app-${hoveredSeg.appId})` }}
              />
              <span>
                <strong>{hoveredSeg.meta.name}</strong>: {formatBytes(hoveredSeg.bytes)} (
                {hoveredSeg.count})
              </span>
            </>
          ) : (
            <span>
              {stats.fileCount} file{stats.fileCount === 1 ? '' : 's'} stored locally
            </span>
          )}
        </div>

        <div className="hrd-backup-row">
          <button
            type="button"
            className="br-btn br-btn-subtle br-btn-xs"
            onClick={() => void onBackupWorkspace()}
            title="Export full workspace backup (.zip)"
          >
            <Archive size={12} /> Backup
          </button>
          <button
            type="button"
            className="br-btn br-btn-subtle br-btn-xs"
            onClick={onRestoreBackupClick}
            title="Restore or merge from .zip backup"
          >
            <Upload size={12} /> Restore
          </button>
        </div>
      </div>
    </aside>
  );
}
