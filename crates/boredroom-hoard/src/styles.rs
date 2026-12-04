pub const HOARD_CSS: &str = r#"
.hrd-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--bg-app);
  color: var(--text-primary);
  overflow: hidden;
  position: relative;
}

.hrd-workspace {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
  position: relative;
}

/* Header Search Input (Centered Apple Finder Style) */
.hrd-header-center {
  display: flex;
  align-items: center;
  gap: 8px;
}

.hrd-search-box {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  width: 196px;
  padding: 0 8px;
  border-radius: 7px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  color: var(--text-muted);
  transition: width var(--transition-fast), border-color var(--transition-fast), background var(--transition-fast), box-shadow var(--transition-fast);
}

.hrd-search-box:focus-within {
  width: 232px;
  background: var(--bg-surface);
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
  color: var(--text-secondary);
}

.hrd-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
}

.hrd-search-input::placeholder {
  color: var(--text-muted);
}

.hrd-search-clear {
  border: none;
  background: transparent;
  color: var(--text-muted);
  width: 18px;
  height: 18px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  font-size: 13px;
  line-height: 1;
}

.hrd-search-clear:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

/* Finder Sidebar (--bg-sidebar) */
.hrd-sidebar {
  width: 220px;
  flex-shrink: 0;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  padding: 12px 10px 10px;
  gap: 14px;
  overflow-y: auto;
  user-select: none;
}

.hrd-side-section {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.hrd-side-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px 5px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-muted);
}

.hrd-side-add-btn {
  border: none;
  background: transparent;
  color: var(--text-muted);
  width: 22px;
  height: 22px;
  border-radius: 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.hrd-side-add-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.hrd-side-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 400;
  text-align: left;
  cursor: pointer;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.hrd-side-item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.hrd-side-item.active {
  background: var(--bg-active);
  color: var(--text-primary);
  font-weight: 500;
}

.hrd-side-item-left {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
}

.hrd-side-item-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hrd-side-icon {
  color: var(--text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.hrd-side-item.active .hrd-side-icon {
  color: var(--text-primary);
}

.hrd-side-count {
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  flex-shrink: 0;
}

.hrd-folder-create {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 4px 6px;
}

.hrd-folder-input {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
}

.hrd-folder-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

/* Quiet Sidebar Storage Footer */
.hrd-storage-foot {
  margin-top: auto;
  padding: 10px 8px 4px;
  border-top: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.hrd-storage-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-secondary);
}

.hrd-storage-bar {
  height: 4px;
  border-radius: var(--radius-pill);
  background: var(--bg-active);
  overflow: hidden;
  display: flex;
  gap: 1px;
}

.hrd-storage-sub {
  font-size: 11px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

/* Main Content Area */
.hrd-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-canvas);
  overflow: hidden;
  position: relative;
}

.hrd-subbar {
  justify-content: space-between;
  padding: 0 16px;
  background: var(--bg-surface);
}

.hrd-subbar-left,
.hrd-subbar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.hrd-crumb {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hrd-crumb-meta {
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.hrd-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 20px 32px;
  position: relative;
}

/* Serene Finder Empty State */
.hrd-empty {
  height: 100%;
  min-height: 360px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 32px 24px;
  gap: 10px;
}

.hrd-empty-icon {
  width: 48px;
  height: 48px;
  border-radius: 13px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-xs);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  margin-bottom: 4px;
}

.hrd-empty-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.018em;
  color: var(--text-primary);
}

.hrd-empty-sub {
  margin: 0;
  max-width: 380px;
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.5;
}

.hrd-empty-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.hrd-empty-sample {
  margin-top: 10px;
  font-size: 12.5px;
  color: var(--text-muted);
}

/* Finder Icon Grid */
.hrd-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(244px, 1fr));
  gap: 12px;
}

.hrd-card {
  position: relative;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  cursor: pointer;
  box-shadow: var(--shadow-xs);
  transition: transform var(--transition-fast), border-color var(--transition-fast), box-shadow var(--transition-fast);
}

.hrd-card:hover {
  transform: translateY(-1px);
  border-color: var(--border-strong);
  box-shadow: var(--shadow-sm);
}

.hrd-card.selected {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.hrd-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.hrd-file-icon {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.hrd-file-icon-sm {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.hrd-card-quick {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.hrd-icon-action {
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background var(--transition-fast), color var(--transition-fast), opacity var(--transition-fast);
}

.hrd-icon-action:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.hrd-icon-action.starred {
  color: #D97706;
}

.hrd-icon-action.danger:hover {
  background: var(--danger-soft);
  color: var(--danger);
}

.hrd-card-title {
  font-size: 13.5px;
  font-weight: 500;
  letter-spacing: -0.01em;
  color: var(--text-primary);
  line-height: 1.35;
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 36px;
}

.hrd-card-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border-subtle);
}

.hrd-card-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  color: var(--text-muted);
  flex-shrink: 0;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.hrd-card-folder {
  font-size: 11px;
  color: var(--text-faint);
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
}

.hrd-card-foot-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

/* Finder List Table */
.hrd-list-wrap {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  overflow: hidden;
  box-shadow: var(--shadow-xs);
}

.hrd-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

.hrd-table th {
  text-align: left;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-muted);
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  user-select: none;
  white-space: nowrap;
}

.hrd-th-btn {
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}

.hrd-th-btn:hover {
  color: var(--text-primary);
}

.hrd-table td {
  padding: 9px 12px;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 13px;
  vertical-align: middle;
  color: var(--text-secondary);
}

.hrd-table tbody tr:last-child td {
  border-bottom: none;
}

.hrd-table tbody tr {
  cursor: pointer;
  transition: background var(--transition-fast);
}

.hrd-table tbody tr:hover {
  background: var(--bg-hover);
}

.hrd-table tbody tr.selected {
  background: var(--accent-soft);
}

.hrd-row-name {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.hrd-row-title {
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hrd-ver-tag {
  font-size: 10.5px;
  color: var(--text-muted);
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  border-radius: 4px;
  padding: 0 5px;
  line-height: 17px;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.hrd-mono-cell {
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
}

.hrd-row-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
}

/* Drag-and-Drop Overlay */
.hrd-drop-overlay {
  position: absolute;
  inset: 14px;
  border-radius: 14px;
  border: 1.5px dashed var(--accent);
  background: color-mix(in srgb, var(--bg-surface) 90%, var(--accent-soft));
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  z-index: 40;
  pointer-events: none;
}

.hrd-drop-title {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--text-primary);
}

.hrd-drop-sub {
  font-size: 12.5px;
  color: var(--text-secondary);
}

/* Finder Inspector Drawer */
.hrd-inspector {
  width: 336px;
  max-width: 92vw;
  flex-shrink: 0;
  background: var(--bg-surface);
  border-left: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.hrd-inspector-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 44px;
  padding: 0 12px 0 14px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.hrd-inspector-title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.hrd-inspector-body {
  flex: 1;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.hrd-insp-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.hrd-insp-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-muted);
}

.hrd-preview-box {
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  border-radius: 9px;
  padding: 12px;
  font-size: 12.5px;
  overflow: hidden;
}

.hrd-pdf-thumb svg {
  width: 100%;
  height: auto;
  border-radius: 5px;
  display: block;
  box-shadow: var(--shadow-xs);
  background: #ffffff;
}

.hrd-meta-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px 12px;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
}

.hrd-meta-k {
  font-size: 11px;
  color: var(--text-muted);
}

.hrd-meta-v {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hrd-version-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  font-size: 12px;
}

.hrd-tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: 6px;
  font-size: 11.5px;
  color: var(--text-secondary);
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
}

.hrd-tag-rm {
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  padding: 0;
  font-size: 12px;
  line-height: 1;
}

.hrd-tag-rm:hover {
  color: var(--text-primary);
}

@media (max-width: 960px) {
  .hrd-sidebar {
    width: 186px;
  }
  .hrd-search-box {
    width: 140px;
  }
  .hrd-search-box:focus-within {
    width: 168px;
  }
  .hrd-inspector {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    z-index: 30;
    box-shadow: var(--shadow-md);
  }
}
"#;
