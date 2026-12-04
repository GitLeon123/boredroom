/// Scoped stylesheet for Boredroom Typo — Modern Apple Pages / Google Docs + Notion aesthetic.
/// Relies on shared tokens in `styles/boredroom.css` so Light & Dark modes stay harmonious.
pub const TYPO_STYLES: &str = r##"
.typo-root {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  background: var(--bg-canvas);
  color: var(--text-primary);
  position: relative;
  overflow: hidden;
}

.typo-count-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10.5px;
  font-weight: 600;
}

/* ==========================================================================
   38px Formatting Ribbon (Google Docs / Apple Pages)
   ========================================================================== */

.typo-format-bar {
  position: relative;
  z-index: 25;
  overflow: visible !important;
  flex-wrap: wrap;
  height: auto;
  min-height: var(--toolbar-height);
  padding: 4px 12px;
  gap: 2px;
}

.typo-tb-dropdown {
  min-width: 72px;
  justify-content: space-between;
  padding: 0 8px;
}

.typo-tb-label {
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.typo-tb-size {
  min-width: 46px;
  justify-content: space-between;
  padding: 0 7px;
  font-variant-numeric: tabular-nums;
}

.typo-fmt-glyph {
  font-size: 13px;
  line-height: 1;
}

.typo-fmt-italic {
  font-family: var(--font-serif);
  font-size: 14px;
}

.typo-color-icon {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  line-height: 1;
  font-size: 12.5px;
  font-weight: 600;
  gap: 1px;
}

.typo-color-bar {
  width: 13px;
  height: 2.5px;
  border-radius: 2px;
  background: var(--accent);
}

.typo-tb-spacer {
  flex: 1;
  min-width: 8px;
}

.typo-page-toggle {
  flex-shrink: 0;
}

/* ==========================================================================
   Menus & Popovers
   ========================================================================== */

.typo-menu-wide {
  min-width: 246px;
}

.typo-menu-active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 500;
}

.typo-menu-scroll {
  max-height: 210px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.typo-truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 165px;
}

.typo-size-menu {
  min-width: 78px;
  max-height: 260px;
  overflow-y: auto;
}

.typo-align-menu {
  min-width: 138px;
}

.typo-style-opt-p { font-size: 13px; font-weight: 400; }
.typo-style-opt-h1 { font-size: 17px; font-weight: 700; letter-spacing: -0.02em; }
.typo-style-opt-h2 { font-size: 15px; font-weight: 650; letter-spacing: -0.015em; }
.typo-style-opt-h3 { font-size: 13.5px; font-weight: 600; }
.typo-style-opt-quote { font-size: 13px; font-style: italic; color: var(--text-secondary); }
.typo-style-opt-callout { font-size: 13px; font-weight: 500; }
.typo-style-opt-code { font-family: var(--font-mono); font-size: 12px; }

.typo-palette-popover {
  padding: 8px;
  min-width: 196px;
}

.typo-swatch-grid {
  display: grid;
  grid-template-columns: repeat(5, 30px);
  gap: 5px;
  padding: 4px 2px 2px;
}

.typo-swatch-btn {
  width: 30px;
  height: 30px;
  border-radius: 7px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: transform var(--transition-fast), border-color var(--transition-fast);
}

.typo-swatch-btn:hover {
  transform: scale(1.06);
  border-color: var(--border-strong);
}

.typo-swatch-reset {
  color: var(--text-primary);
}

.typo-swatch-none {
  color: var(--text-muted);
  font-weight: 500;
}

.typo-popover-panel {
  padding: 10px;
  min-width: 268px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.typo-pop-stack {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 2px;
}

.typo-pop-form-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px;
}

.typo-pop-input {
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
  transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
}

.typo-pop-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.typo-pop-num {
  width: 54px;
  flex: 0 0 54px;
  text-align: center;
}

.typo-pop-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 2px;
}

.typo-pop-primary {
  height: 28px;
  padding: 0 12px;
  border: none;
  border-radius: 7px;
  background: var(--accent);
  color: var(--accent-on);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--transition-fast);
}

.typo-pop-primary:hover {
  background: var(--accent-hover);
}

.typo-subtle-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background var(--transition-fast), color var(--transition-fast), border-color var(--transition-fast);
}

.typo-subtle-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
  border-color: var(--border-strong);
}

.typo-subtle-btn.active {
  background: var(--accent-soft);
  color: var(--accent);
  border-color: transparent;
}

.typo-subtle-btn.danger:hover {
  background: var(--danger-soft);
  color: var(--danger);
  border-color: transparent;
}

.typo-subtle-btn:disabled {
  opacity: 0.4;
  pointer-events: none;
}

.typo-upload-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  width: 100%;
  height: 34px;
  border-radius: 8px;
  border: 1px dashed var(--border-strong);
  background: var(--bg-surface-subtle);
  color: var(--text-primary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--transition-fast), border-color var(--transition-fast);
}

.typo-upload-btn:hover {
  background: var(--bg-hover);
  border-color: var(--accent);
}

.typo-pop-empty {
  padding: 12px 10px;
  font-size: 12px;
  color: var(--text-muted);
  text-align: center;
}

.typo-version-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 8px;
  border-radius: 7px;
}

.typo-version-row:hover {
  background: var(--bg-hover);
}

.typo-version-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.typo-version-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.typo-version-sub {
  font-size: 11px;
  color: var(--text-muted);
}

/* Table Dimension Picker */
.typo-table-picker {
  min-width: 212px;
}

.typo-table-picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px;
}

.typo-picker-dims {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

.typo-grid-matrix {
  display: grid;
  grid-template-columns: repeat(6, 22px);
  gap: 4px;
  padding: 4px 2px;
}

.typo-grid-cell {
  width: 22px;
  height: 22px;
  border-radius: 4px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  cursor: pointer;
  padding: 0;
  transition: background 80ms ease, border-color 80ms ease;
}

.typo-grid-cell.lit {
  background: var(--accent-soft);
  border-color: var(--accent);
}

.typo-picker-x {
  font-size: 12px;
  color: var(--text-muted);
}

/* ==========================================================================
   Find & Replace Strip
   ========================================================================== */

.typo-find-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 14px;
  background: var(--bg-surface-subtle);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.typo-find-group {
  display: flex;
  align-items: center;
  gap: 4px;
}

.typo-find-input {
  width: 176px;
  height: 28px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
}

.typo-find-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.typo-find-count {
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  min-width: 44px;
  text-align: center;
}

/* ==========================================================================
   Workspace Body & Collapsible Panels
   ========================================================================== */

.typo-body {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  position: relative;
}

.typo-outline {
  width: 228px;
  flex-shrink: 0;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.typo-comments {
  width: 292px;
  flex-shrink: 0;
  background: var(--bg-sidebar);
  border-left: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.typo-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-subtle);
}

.typo-panel-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
}

.typo-panel-empty {
  padding: 20px 14px;
  font-size: 12.5px;
  color: var(--text-muted);
  line-height: 1.5;
}

.typo-outline-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.typo-toc-item {
  display: block;
  width: 100%;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  text-align: left;
  padding: 5px 9px;
  border-radius: 6px;
  font-size: 12.5px;
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.typo-toc-item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.typo-toc-item.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 500;
}

.typo-toc-item.lvl-1 { font-weight: 550; color: var(--text-primary); }
.typo-toc-item.lvl-2 { padding-left: 18px; }
.typo-toc-item.lvl-3 { padding-left: 28px; font-size: 12px; color: var(--text-muted); }

.typo-outline-foot {
  padding: 10px 12px;
  border-top: 1px solid var(--border-subtle);
}

.typo-progress-head {
  display: flex;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-muted);
}

.typo-progress-track {
  height: 4px;
  border-radius: 999px;
  background: var(--border-subtle);
  overflow: hidden;
  margin-top: 6px;
}

.typo-progress-fill {
  height: 100%;
  background: var(--accent);
  transition: width var(--transition-med);
}

/* ==========================================================================
   Paper Sheet (Page Mode) & Pageless (Notion Mode)
   ========================================================================== */

.typo-canvas-scroll {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  scroll-behavior: smooth;
  cursor: text;
}

.typo-canvas-scroll.page-mode {
  background: var(--bg-canvas);
  padding: 28px 24px 88px;
}

.typo-canvas-scroll.pageless-mode {
  background: var(--bg-app);
  padding: 36px 28px 110px;
}

.typo-page {
  width: 100%;
  margin: 0 auto;
  position: relative;
  color: var(--text-primary);
}

.typo-page.page-mode {
  max-width: 816px;
  min-height: 1056px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 3px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04), 0 8px 28px rgba(0, 0, 0, 0.045);
  padding: 72px 84px;
}

[data-theme="dark"] .typo-page.page-mode {
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.36), 0 0 0 1px var(--border-subtle);
}

.typo-page.pageless-mode {
  max-width: 720px;
  min-height: calc(100vh - 180px);
  background: transparent;
  padding: 12px 16px 80px;
}

.typo-page.font-sans { font-family: var(--font-sans); }
.typo-page.font-serif { font-family: var(--font-serif); }
.typo-page.font-mono { font-family: var(--font-mono); }

.typo-doc-subtitle {
  display: block;
  width: 100%;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 15px;
  line-height: 1.5;
  padding: 0 0 14px;
  margin-bottom: 12px;
  border-bottom: 1px solid var(--border-subtle);
  outline: none;
}

/* ==========================================================================
   WYSIWYG Blocks & ContentEditable Typography
   ========================================================================== */

.typo-blocks {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.typo-block-row {
  position: relative;
  display: flex;
  align-items: flex-start;
  border-radius: 6px;
}

.typo-block-row.has-find-hit {
  background: color-mix(in srgb, var(--warning) 10%, transparent);
  box-shadow: inset 2px 0 0 var(--warning);
}

.typo-gutter {
  position: absolute;
  left: -44px;
  top: 3px;
  display: flex;
  align-items: center;
  gap: 1px;
  opacity: 0;
  transition: opacity var(--transition-fast);
  user-select: none;
}

.typo-block-row:hover .typo-gutter,
.typo-block-row.is-focused .typo-gutter {
  opacity: 1;
}

.typo-gutter-btn {
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--text-faint);
  font-size: 14px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
}

.typo-gutter-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.typo-block-main {
  flex: 1;
  min-width: 0;
  position: relative;
}

.typo-ce-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
}

.typo-ce {
  flex: 1;
  min-width: 0;
  min-height: 1.6em;
  outline: none;
  white-space: pre-wrap;
  word-wrap: break-word;
  overflow-wrap: break-word;
  cursor: text;
}

.typo-ce[data-empty="true"]::before {
  content: attr(data-placeholder);
  color: var(--text-faint);
  pointer-events: none;
}

.typo-ce a.typo-inline-link {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}

.typo-ce code.typo-inline-code {
  font-family: var(--font-mono);
  font-size: 0.88em;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
}

/* Block Kind Typography */
.typo-kind-p {
  font-size: 15px;
  line-height: 1.65;
  padding: 2px 0;
}

.typo-kind-h1 {
  font-size: 28px;
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.025em;
  margin-top: 18px;
  margin-bottom: 4px;
}

.typo-block-row:first-child .typo-kind-h1 {
  margin-top: 0;
}

.typo-kind-h2 {
  font-size: 21px;
  font-weight: 650;
  line-height: 1.3;
  letter-spacing: -0.02em;
  margin-top: 14px;
  margin-bottom: 3px;
}

.typo-kind-h3 {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: -0.012em;
  margin-top: 10px;
  margin-bottom: 2px;
}

.typo-kind-list {
  font-size: 15px;
  line-height: 1.62;
  padding: 2px 0;
}

.typo-list-marker {
  min-width: 18px;
  color: var(--text-muted);
  font-weight: 500;
  font-size: 14px;
  line-height: 1.68;
  user-select: none;
  flex-shrink: 0;
  text-align: right;
}

.typo-bullet-marker {
  font-size: 16px;
  line-height: 1.5;
  text-align: center;
}

.typo-check-box {
  width: 16px;
  height: 16px;
  margin-top: 4px;
  border-radius: 4px;
  border: 1.5px solid var(--border-strong);
  background: transparent;
  color: var(--accent-on);
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  padding: 0;
  transition: background var(--transition-fast), border-color var(--transition-fast);
}

.typo-check-box:hover {
  border-color: var(--accent);
}

.typo-check-box.checked {
  background: var(--accent);
  border-color: var(--accent);
}

.typo-kind-list.is-checked .typo-ce {
  text-decoration: line-through;
  color: var(--text-muted);
}

.typo-kind-quote {
  font-size: 15px;
  line-height: 1.62;
  padding: 4px 16px;
  margin: 6px 0;
  border-left: 2.5px solid var(--border-strong);
  color: var(--text-secondary);
  font-style: italic;
}

.typo-kind-callout {
  padding: 12px 14px;
  margin: 8px 0;
  border-radius: 8px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  font-size: 14.5px;
  line-height: 1.6;
}

.typo-callout-icon-btn {
  border: none;
  background: transparent;
  padding: 2px;
  margin-top: 1px;
  border-radius: 5px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.typo-callout-icon-btn:hover {
  background: var(--bg-hover);
}

.typo-kind-code {
  margin: 8px 0;
  border-radius: 8px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  overflow: hidden;
}

.typo-code-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border-subtle);
  font-family: var(--font-sans);
  font-size: 11.5px;
  color: var(--text-muted);
}

.typo-kind-code .typo-ce-row {
  padding: 12px 14px;
}

.typo-kind-code .typo-ce {
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.55;
  tab-size: 2;
}

.typo-kind-divider {
  padding: 14px 0;
  cursor: pointer;
}

.typo-divider-line {
  height: 1px;
  background: var(--border-subtle);
}

/* ==========================================================================
   Slash Command Menu
   ========================================================================== */

.typo-slash-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  width: 276px;
  max-height: 310px;
  overflow-y: auto;
  padding: 5px;
  z-index: 60;
}

.typo-slash-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  border: none;
  background: transparent;
  color: var(--text-primary);
  padding: 6px 8px;
  border-radius: 6px;
  text-align: left;
  cursor: pointer;
}

.typo-slash-item:hover,
.typo-slash-item.selected {
  background: var(--bg-hover);
}

.typo-slash-badge {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  font-size: 11.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  flex-shrink: 0;
}

.typo-slash-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.typo-slash-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
}

.typo-slash-desc {
  font-size: 11.5px;
  color: var(--text-muted);
}

/* ==========================================================================
   Inline Editable Tables
   ========================================================================== */

.typo-table-wrap {
  margin: 12px 0;
}

.typo-table-scroll {
  overflow-x: auto;
  border: 1px solid var(--border-subtle);
  border-radius: 6px;
}

.typo-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

.typo-table th,
.typo-table td {
  border-right: 1px solid var(--border-subtle);
  border-bottom: 1px solid var(--border-subtle);
  padding: 0;
  min-width: 90px;
}

.typo-table th:last-child,
.typo-table td:last-child {
  border-right: none;
}

.typo-table tbody tr:last-child td {
  border-bottom: none;
}

.typo-table th {
  background: var(--bg-surface-subtle);
}

.typo-table-cell-input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--text-primary);
  padding: 8px 10px;
  font-size: 13.5px;
  outline: none;
}

.typo-table th .typo-table-cell-input {
  font-weight: 600;
}

.typo-table-cell-input:focus {
  background: var(--accent-soft);
}

.typo-table-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 6px;
  opacity: 0;
  transition: opacity var(--transition-fast);
}

.typo-table-wrap:hover .typo-table-controls,
.typo-block-row.is-focused .typo-table-controls {
  opacity: 1;
}

.typo-table-btn-group {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

/* ==========================================================================
   Real Images (Upload / URL / Resize)
   ========================================================================== */

.typo-image-card {
  margin: 14px 0;
}

.typo-image-figure {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.typo-image-el {
  max-width: 100%;
  height: auto;
  border-radius: 6px;
  border: 1px solid var(--border-subtle);
  display: block;
}

.typo-image-blocked {
  padding: 16px;
  border-radius: 8px;
  background: var(--bg-surface-subtle);
  color: var(--text-muted);
  font-size: 12.5px;
}

.typo-image-caption {
  font-size: 12.5px;
  color: var(--text-muted);
  text-align: center;
}

.typo-image-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
  opacity: 0;
  transition: opacity var(--transition-fast);
}

.typo-image-card:hover .typo-image-bar,
.typo-block-row.is-focused .typo-image-bar {
  opacity: 1;
}

.typo-image-widths {
  display: flex;
  align-items: center;
  gap: 4px;
}

.typo-width-slider {
  width: 78px;
  accent-color: var(--accent);
}

.typo-image-editor {
  margin-top: 8px;
  padding: 10px;
  border-radius: 8px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

/* ==========================================================================
   Comments Drawer & Block Comment Pill
   ========================================================================== */

.typo-block-comment-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 7px;
  margin-left: 6px;
  margin-top: 2px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  color: var(--text-muted);
  font-size: 11px;
  cursor: pointer;
}

.typo-block-comment-pill:hover {
  color: var(--accent);
  border-color: var(--accent);
}

.typo-comments-composer {
  padding: 12px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.typo-comment-context {
  font-size: 11.5px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.typo-comment-input {
  width: 100%;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--bg-surface);
  color: var(--text-primary);
  padding: 8px 10px;
  font-size: 12.5px;
  resize: vertical;
  outline: none;
}

.typo-comment-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.typo-comments-list {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.typo-comment-card {
  padding: 10px 11px;
  border-radius: 8px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.typo-comment-card.resolved {
  opacity: 0.65;
}

.typo-comment-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
}

.typo-comment-head span {
  font-size: 11px;
  color: var(--text-muted);
}

.typo-comment-target {
  border: none;
  background: var(--bg-surface-subtle);
  color: var(--text-muted);
  font-size: 11.5px;
  text-align: left;
  padding: 4px 7px;
  border-radius: 5px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.typo-comment-target:hover {
  color: var(--text-primary);
}

.typo-comment-body {
  font-size: 13px;
  line-height: 1.45;
  color: var(--text-primary);
}

.typo-comment-actions {
  display: flex;
  justify-content: flex-end;
  gap: 5px;
}

/* ==========================================================================
   Whisper-Quiet Blank Template Hint & Footer
   ========================================================================== */

.typo-blank-hint {
  margin-top: 22px;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 12.5px;
  color: var(--text-faint);
  user-select: none;
}

.typo-blank-hint-link {
  border: none;
  background: transparent;
  padding: 0;
  color: var(--text-muted);
  font-size: 12.5px;
  cursor: pointer;
  text-decoration: underline;
  text-decoration-color: var(--border-strong);
  text-underline-offset: 3px;
  transition: color var(--transition-fast);
}

.typo-blank-hint-link:hover {
  color: var(--accent);
}

.typo-sheet-tail {
  min-height: 220px;
  cursor: text;
}

.typo-footer {
  height: 28px;
  min-height: 28px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px;
  background: var(--bg-surface);
  border-top: 1px solid var(--border-subtle);
  font-size: 11.5px;
  color: var(--text-muted);
  flex-shrink: 0;
  user-select: none;
}

.typo-footer-left,
.typo-footer-right {
  display: flex;
  align-items: center;
  gap: 7px;
}

.typo-footer-tasks {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.typo-dot {
  color: var(--text-faint);
}

/* ==========================================================================
   Responsive & Clean Print Layout
   ========================================================================== */

@media (max-width: 860px) {
  .typo-page.page-mode {
    padding: 40px 28px;
    min-height: calc(100vh - 180px);
  }
  .typo-gutter {
    display: none;
  }
}

@media print {
  .br-app-header,
  .typo-format-bar,
  .typo-find-bar,
  .typo-outline,
  .typo-comments,
  .typo-footer,
  .typo-gutter,
  .typo-table-controls,
  .typo-image-bar,
  .typo-blank-hint,
  .typo-block-comment-pill {
    display: none !important;
  }

  .typo-root,
  .typo-body,
  .typo-canvas-scroll {
    display: block !important;
    overflow: visible !important;
    background: #FFFFFF !important;
    padding: 0 !important;
    height: auto !important;
  }

  .typo-page {
    max-width: 100% !important;
    min-height: auto !important;
    padding: 0 !important;
    border: none !important;
    box-shadow: none !important;
    background: #FFFFFF !important;
  }
}
"##;
