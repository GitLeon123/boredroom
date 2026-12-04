pub const NAPKIN_CSS: &str = r#"
.nk-ico {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  display: inline-block;
}

.nk-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-app);
  color: var(--text-primary);
  overflow: hidden;
}

/* Header Search Input (Apple Notes clean capsule) */
.nk-header-search {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 248px;
  max-width: 36vw;
}

.nk-header-search-ico {
  position: absolute;
  left: 9px;
  color: var(--text-muted);
  display: inline-flex;
  pointer-events: none;
}

.nk-header-search-input {
  width: 100%;
  height: 29px;
  padding: 0 26px 0 28px;
  border-radius: 7px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
  transition: border-color var(--transition-fast), background var(--transition-fast), box-shadow var(--transition-fast);
}

.nk-header-search-input:focus {
  background: var(--bg-surface);
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.nk-header-search-clear {
  position: absolute;
  right: 6px;
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
}

.nk-header-search-clear:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

/* Warm Minimal 3-Pane Body (Apple Notes + Notion) */
.nk-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
  background: var(--bg-app);
}

/* PANE 1: Collapsible Notebooks & Tags Sidebar (#F7F7F5 light / #1D1D1D dark) */
.nk-sidebar {
  width: 214px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-subtle);
  padding: 12px 10px 16px;
  gap: 16px;
  min-height: 0;
  overflow-y: auto;
}

.nk-side-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nk-side-label {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  padding: 2px 9px 4px;
  letter-spacing: 0.01em;
}

.nk-nav-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  height: 30px;
  padding: 0 9px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 450;
  text-align: left;
  cursor: pointer;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.nk-nav-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.nk-nav-btn.active {
  background: var(--bg-active);
  color: var(--text-primary);
  font-weight: 600;
}

.nk-nav-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.nk-nav-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nk-count {
  font-size: 11.5px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.nk-new-nb-row {
  display: flex;
  gap: 4px;
  padding: 6px 4px 0;
}

.nk-mini-input {
  height: 28px;
  padding: 3px 8px;
  font-size: 12px;
}

.nk-tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 2px 6px;
}

.nk-tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.nk-tag-chip:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.nk-tag-chip.active {
  background: var(--bg-active);
  color: var(--text-primary);
  font-weight: 600;
}

/* PANE 2: Clean Chronological Notes List */
.nk-list-pane {
  width: 274px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-app);
  border-right: 1px solid var(--border-subtle);
  min-height: 0;
  overflow: hidden;
}

.nk-list-head {
  height: 38px;
  padding: 0 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.nk-list-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nk-list-count {
  font-size: 11.5px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.nk-notes-list {
  flex: 1;
  overflow-y: auto;
  padding: 6px 8px 18px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nk-note-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 11px;
  border-radius: 8px;
  cursor: pointer;
  position: relative;
  transition: background var(--transition-fast);
}

.nk-note-row::after {
  content: "";
  position: absolute;
  left: 11px;
  right: 11px;
  bottom: 0;
  height: 1px;
  background: var(--border-subtle);
  opacity: 0.65;
}

.nk-note-row:last-child::after,
.nk-note-row.active::after,
.nk-note-row:hover::after {
  opacity: 0;
}

.nk-note-row:hover {
  background: var(--bg-hover);
}

.nk-note-row.active {
  background: var(--bg-active);
}

.nk-note-row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.nk-note-row-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.nk-note-row-title.untitled {
  color: var(--text-muted);
  font-weight: 500;
}

.nk-pin-btn {
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  padding: 2px;
  border-radius: 5px;
  flex-shrink: 0;
  opacity: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: opacity var(--transition-fast), color var(--transition-fast);
}

.nk-note-row:hover .nk-pin-btn,
.nk-pin-btn.pinned {
  opacity: 1;
}

.nk-pin-btn.pinned {
  color: var(--warning);
}

.nk-note-row-sub {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}

.nk-note-date {
  font-size: 11.5px;
  color: var(--text-muted);
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.nk-note-snippet {
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.nk-note-row-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--text-muted);
  margin-top: 1px;
}

/* PANE 3: Expansive Calm Note Canvas */
.nk-editor-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-surface);
  overflow: hidden;
}

.nk-format-bar {
  justify-content: space-between;
}

.nk-link-popover {
  padding: 6px;
  min-width: 236px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nk-link-custom-row {
  display: flex;
  gap: 5px;
  padding: 4px 6px 6px;
}

.nk-editor-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 32px 44px 72px;
}

.nk-editor-inner {
  max-width: 720px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.nk-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  min-height: 24px;
}

.nk-meta-date {
  font-size: 12px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.nk-tags-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.nk-tag-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  border-radius: 5px;
  background: var(--bg-surface-subtle);
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 500;
}

.nk-tag-rm {
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  padding: 0;
  font-size: 12px;
  line-height: 1;
}

.nk-tag-rm:hover {
  color: var(--text-primary);
}

.nk-tag-input {
  width: 82px;
  height: 22px;
  padding: 0 6px;
  font-size: 11.5px;
  border-radius: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  outline: none;
  transition: border-color var(--transition-fast), background var(--transition-fast), width var(--transition-fast);
}

.nk-tag-input:hover {
  background: var(--bg-hover);
}

.nk-tag-input:focus {
  width: 116px;
  background: var(--bg-surface);
  border-color: var(--border-strong);
  color: var(--text-primary);
}

/* Title Input (Notion / Apple Notes clean display title) */
.nk-title-input {
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  font-family: var(--font-display);
  font-size: 30px;
  font-weight: 700;
  letter-spacing: -0.028em;
  line-height: 1.22;
  color: var(--text-primary);
  padding: 0;
}

.nk-title-input::placeholder {
  color: var(--text-faint);
}

/* Rich WYSIWYG ContentEditable Surface */
.nk-rich-editor {
  min-height: 240px;
  outline: none;
  font-size: 15px;
  line-height: 1.72;
  color: var(--text-primary);
  word-break: break-word;
}

.nk-rich-editor:empty::before {
  content: attr(data-placeholder);
  color: var(--text-faint);
  pointer-events: none;
}

.nk-rich-editor p {
  margin: 0 0 0.55em;
}

.nk-rich-editor h2 {
  font-family: var(--font-display);
  font-size: 20px;
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.3;
  margin: 0.9em 0 0.4em;
  color: var(--text-primary);
}

.nk-rich-editor h3 {
  font-family: var(--font-display);
  font-size: 17px;
  font-weight: 600;
  margin: 0.8em 0 0.35em;
}

.nk-rich-editor ul,
.nk-rich-editor ol {
  margin: 0.35em 0 0.65em;
  padding-left: 22px;
}

.nk-rich-editor li {
  margin: 0.2em 0;
}

.nk-rich-editor blockquote {
  margin: 0.65em 0;
  padding: 4px 0 4px 14px;
  border-left: 2.5px solid var(--border-strong);
  color: var(--text-secondary);
}

/* Live Clickable [[Page Links]] Strip */
.nk-links-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 12px;
  border-top: 1px solid var(--border-subtle);
}

.nk-links-strip-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-muted);
  margin-right: 4px;
}

.nk-wikilink-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--transition-fast), border-color var(--transition-fast);
}

.nk-wikilink-pill:hover {
  background: var(--accent-soft);
  border-color: transparent;
  color: var(--accent);
}

.nk-wikilink-pill.missing {
  border-style: dashed;
  color: var(--text-secondary);
}

/* Clean Hairline Sections (Checklist, Sketch, Backlinks) */
.nk-section-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 16px;
  margin-top: 4px;
  border-top: 1px solid var(--border-subtle);
}

.nk-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.nk-section-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-muted);
}

.nk-section-meta {
  font-size: 11.5px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.nk-subtle-link {
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 5px;
}

.nk-subtle-link:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

/* Interactive Checklist */
.nk-check-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nk-check-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 4px 6px;
  border-radius: 6px;
  transition: background var(--transition-fast);
}

.nk-check-row:hover {
  background: var(--bg-hover);
}

.nk-check-box {
  width: 15px;
  height: 15px;
  accent-color: var(--accent);
  cursor: pointer;
  flex-shrink: 0;
}

.nk-check-text {
  flex: 1;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 14px;
  line-height: 1.45;
}

.nk-check-text.done {
  text-decoration: line-through;
  color: var(--text-muted);
}

.nk-check-del {
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  opacity: 0;
  font-size: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.nk-check-row:hover .nk-check-del {
  opacity: 1;
}

.nk-check-del:hover {
  background: var(--bg-active);
  color: var(--text-primary);
}

.nk-check-add-row {
  padding: 2px 6px;
}

.nk-check-add-input {
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 13.5px;
  padding: 4px 0;
}

.nk-check-add-input::placeholder {
  color: var(--text-faint);
}

/* Freehand Napkin Sketch Pad */
.nk-sketch-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.nk-sketch-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.nk-sketch-tools {
  display: flex;
  align-items: center;
  gap: 3px;
  flex-wrap: wrap;
}

.nk-swatch-dot {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  display: inline-block;
}

.nk-dot-ink {
  background: var(--text-primary);
}

.nk-sketch-surface {
  position: relative;
  width: 100%;
  aspect-ratio: 640 / 270;
  border-radius: 10px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  overflow: hidden;
  touch-action: none;
}

.nk-sketch-canvas {
  width: 100%;
  height: 100%;
  display: block;
  cursor: crosshair;
}

.nk-sketch-canvas.nk-cursor-eraser {
  cursor: cell;
}

.nk-sketch-watermark {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  font-size: 13px;
  color: var(--text-faint);
}

/* Backlinks */
.nk-backlinks-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.nk-backlink-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 7px;
  border: none;
  background: var(--bg-surface-subtle);
  text-align: left;
  cursor: pointer;
  transition: background var(--transition-fast);
}

.nk-backlink-item:hover {
  background: var(--bg-hover);
}

.nk-backlink-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
}

.nk-backlink-snippet {
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Whisper-quiet blank workspace footer */
.nk-quiet-empty-foot {
  margin-top: 28px;
  padding-top: 14px;
  border-top: 1px solid var(--border-subtle);
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--text-muted);
}

.nk-empty-wrap {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 36px 20px;
  gap: 8px;
  color: var(--text-muted);
  font-size: 13px;
}

@media (max-width: 960px) {
  .nk-sidebar {
    width: 176px;
  }
  .nk-list-pane {
    width: 224px;
  }
  .nk-editor-scroll {
    padding: 22px 24px 48px;
  }
}
"#;
