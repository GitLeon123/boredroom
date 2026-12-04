//! Scoped CSS for Squint PDF Viewer (`.sq-*`), crafted to the Apple Preview + Notion design system.

pub const SQUINT_CSS: &str = r#"
.sq-app {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--bg-canvas);
  color: var(--text-primary);
  position: relative;
  overflow: hidden;
}

/* Header Center Borderless Preview Controls */
.sq-header-controls {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.sq-page-inline {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12.5px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  padding: 0 2px;
}

.sq-page-input {
  width: 32px;
  height: 24px;
  text-align: center;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: var(--text-primary);
  font-size: 12.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  outline: none;
  transition: background var(--transition-fast), border-color var(--transition-fast);
}

.sq-page-input:hover:not(:disabled) {
  background: var(--bg-hover);
}

.sq-page-input:focus {
  background: var(--bg-surface);
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.sq-page-input:disabled {
  opacity: 0.45;
  pointer-events: none;
}

.sq-zoom-label {
  min-width: 44px;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
}

.sq-squint-btn {
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  padding: 0 7px;
}

.sq-ann-count {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}

.br-tool-btn.active .sq-ann-count {
  color: var(--accent);
}

/* Inline Apple Preview Find Bar */
.sq-find-bar {
  height: var(--toolbar-height);
  min-height: var(--toolbar-height);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 14px;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.sq-find-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.sq-find-input-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  width: 240px;
  padding: 0 8px;
  border-radius: 6px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  color: var(--text-muted);
  transition: border-color var(--transition-fast), background var(--transition-fast), box-shadow var(--transition-fast);
}

.sq-find-input-wrap:focus-within {
  background: var(--bg-surface);
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
  color: var(--text-secondary);
}

.sq-find-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
}

.sq-find-input::placeholder {
  color: var(--text-muted);
}

.sq-find-count {
  font-size: 11.5px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.sq-find-snippet {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
}

/* Main 3-Pane Reader Body */
.sq-body {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  position: relative;
}

/* Left Thumbnail Sidebar (--bg-sidebar) */
.sq-thumbs {
  width: 152px;
  flex-shrink: 0;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-subtle);
  overflow-y: auto;
  padding: 12px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  user-select: none;
}

.sq-thumbs-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px 4px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-muted);
}

.sq-thumb-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 7px 6px 6px;
  border-radius: 8px;
  border: 1.5px solid transparent;
  background: transparent;
  cursor: pointer;
  transition: background var(--transition-fast), border-color var(--transition-fast);
}

.sq-thumb-card:hover {
  background: var(--bg-hover);
}

.sq-thumb-card.active {
  background: var(--bg-active);
  border-color: var(--accent);
}

.sq-thumb-preview {
  background: #ffffff;
  border-radius: 4px;
  overflow: hidden;
  box-shadow: var(--shadow-xs);
  line-height: 0;
  max-width: 112px;
}

.sq-thumb-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

.sq-thumb-card.active .sq-thumb-meta {
  color: var(--text-primary);
  font-weight: 600;
}

.sq-thumb-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  display: inline-block;
}

.sq-thumb-dot.match {
  background: #D97706;
}

.sq-thumb-dot.note {
  background: var(--accent);
}

/* Center Page Canvas Stage */
.sq-stage {
  flex: 1;
  min-width: 0;
  overflow: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24px 28px 48px;
  gap: 14px;
  background: var(--bg-canvas);
  position: relative;
}

/* Serene Apple Preview Empty Dropzone */
.sq-empty-wrap {
  flex: 1;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
}

.sq-dropzone {
  width: 100%;
  max-width: 432px;
  padding: 42px 32px 36px;
  border-radius: 16px;
  background: var(--bg-surface);
  border: 1.5px dashed var(--border-strong);
  box-shadow: var(--shadow-xs);
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 10px;
  transition: border-color var(--transition-fast), background var(--transition-fast), box-shadow var(--transition-fast);
}

.sq-dropzone.dragging {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--bg-surface) 92%, var(--accent-soft));
  box-shadow: 0 0 0 4px var(--accent-ring);
}

.sq-dropzone-icon {
  width: 50px;
  height: 50px;
  border-radius: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 4px;
}

.sq-dropzone-title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--text-primary);
}

.sq-dropzone-sub {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-secondary);
  max-width: 320px;
}

.sq-dropzone-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

/* Annotation Placement Floating Pill */
.sq-tool-banner {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px 6px 14px;
  border-radius: var(--radius-pill);
  background: var(--bg-surface);
  border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-sm);
  font-size: 12.5px;
  color: var(--text-primary);
}

/* Rendered PDF Page Surface */
.sq-page-frame {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08), 0 0 0 1px var(--border-subtle);
  background: transparent;
  transition: box-shadow var(--transition-fast);
  flex-shrink: 0;
}

[data-theme="dark"] .sq-page-frame {
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45), 0 0 0 1px var(--border-subtle);
}

.sq-page-frame.placing {
  cursor: crosshair;
  box-shadow: 0 0 0 2px var(--accent), var(--shadow-md);
}

.sq-page-rotator {
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
  border-radius: 4px;
  overflow: hidden;
  transition: transform var(--transition-med);
}

/* Encrypted / Parse Notice Card */
.sq-notice-card {
  width: 100%;
  max-width: 480px;
  margin: auto;
  padding: 26px 28px;
  border-radius: 14px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-sm);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sq-notice-eyebrow {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.sq-notice-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--text-primary);
}

.sq-notice-body {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--text-secondary);
}

.sq-notice-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  flex-wrap: wrap;
}

/* Browser-Native PDF Fallback */
.sq-native-wrap {
  width: 100%;
  max-width: 1040px;
  flex: 1;
  min-height: 480px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sq-native-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  font-size: 12.5px;
  color: var(--text-secondary);
}

.sq-native-frame {
  width: 100%;
  flex: 1;
  min-height: 520px;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  background: var(--bg-surface);
  box-shadow: var(--shadow-xs);
}

/* Right Side Drawer (Annotations / Extract Text) */
.sq-drawer {
  width: 304px;
  max-width: 92vw;
  flex-shrink: 0;
  background: var(--bg-surface);
  border-left: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.sq-drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px 8px 12px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.sq-drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.sq-section-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-muted);
  margin-bottom: 6px;
}

.sq-tool-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.sq-tool-chip {
  height: 30px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: background var(--transition-fast), border-color var(--transition-fast), color var(--transition-fast);
}

.sq-tool-chip:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.sq-tool-chip.active {
  background: var(--accent-soft);
  border-color: color-mix(in srgb, var(--accent) 36%, transparent);
  color: var(--accent);
}

.sq-swatch-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sq-swatch {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid transparent;
  cursor: pointer;
  transition: transform var(--transition-fast);
}

.sq-swatch:hover {
  transform: scale(1.1);
}

.sq-swatch.active {
  border-color: var(--text-primary);
  box-shadow: 0 0 0 2px var(--bg-surface);
}

.sq-textarea {
  width: 100%;
  min-height: 68px;
  padding: 8px 10px;
  border-radius: 7px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  color: var(--text-primary);
  font-size: 12.5px;
  line-height: 1.45;
  resize: vertical;
  outline: none;
  transition: border-color var(--transition-fast), background var(--transition-fast), box-shadow var(--transition-fast);
}

.sq-textarea:focus {
  border-color: var(--accent);
  background: var(--bg-surface);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.sq-ann-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.sq-ann-item {
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  display: flex;
  flex-direction: column;
  gap: 5px;
  cursor: pointer;
  transition: border-color var(--transition-fast), background var(--transition-fast);
}

.sq-ann-item:hover {
  border-color: var(--border-strong);
  background: var(--bg-surface);
}

.sq-ann-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-secondary);
}

.sq-ann-page {
  font-size: 11px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.sq-ann-text {
  font-size: 12.5px;
  color: var(--text-primary);
  line-height: 1.45;
  word-break: break-word;
}

.sq-extract-box {
  width: 100%;
  flex: 1;
  min-height: 280px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.55;
  resize: none;
  outline: none;
}

/* Drag & Drop Overlay when a PDF is already open */
.sq-drop-overlay {
  position: absolute;
  inset: 14px;
  z-index: 40;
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
  pointer-events: none;
}

.sq-drop-title {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--text-primary);
}

.sq-drop-sub {
  font-size: 12.5px;
  color: var(--text-secondary);
}

/* Switcher active check dot */
.sq-menu-check {
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
  flex-shrink: 0;
}

@media (max-width: 900px) {
  .sq-thumbs {
    width: 124px;
  }
  .sq-drawer {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    z-index: 30;
    box-shadow: var(--shadow-md);
  }
}
"#;
