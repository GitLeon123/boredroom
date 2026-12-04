pub const CELLMATE_STYLES: &str = r##"
.cm-root {
  --cm-grid-line: rgba(55, 53, 47, 0.09);
  --cm-cell-border-strong: rgba(29, 29, 31, 0.42);
  --cm-hdr-bg: #F7F7F5;
  --cm-hdr-border: rgba(55, 53, 47, 0.13);
  flex: 1;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-app);
  color: var(--text-primary);
  font-family: var(--font-sans);
}

[data-theme="dark"] .cm-root {
  --cm-grid-line: rgba(255, 255, 255, 0.08);
  --cm-cell-border-strong: rgba(237, 237, 236, 0.36);
  --cm-hdr-bg: #202020;
  --cm-hdr-border: rgba(255, 255, 255, 0.12);
}

/* Header Action Menus */
.cm-menu-trigger {
  height: 28px;
  padding: 0 8px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-secondary);
}

.cm-menu-trigger:hover,
.cm-menu-trigger.active {
  color: var(--text-primary);
}

.cm-export-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--accent) 26%, transparent);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 12.5px;
  font-weight: 550;
  cursor: pointer;
  white-space: nowrap;
  transition: background var(--transition-fast), border-color var(--transition-fast);
}

.cm-export-btn:hover {
  background: color-mix(in srgb, var(--accent) 16%, transparent);
  border-color: color-mix(in srgb, var(--accent) 42%, transparent);
}

/* Single Clean 38px Google Sheets Formatting Toolbar */
.cm-toolbar {
  position: relative;
  overflow: visible !important;
  z-index: 26;
}

.cm-toolbar-scroll {
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  min-width: 0;
  flex-wrap: nowrap;
}

.cm-tb-icon-btn {
  position: relative;
  min-width: 26px;
  height: 26px;
  padding: 0 5px;
  font-size: 12px;
}

.cm-tb-mono {
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.cm-tb-select {
  height: 26px;
  padding: 0 4px 0 6px;
  font-size: 12px;
  max-width: 94px;
}

.cm-tb-size-select {
  height: 26px;
  padding: 0 4px 0 6px;
  font-size: 12px;
  width: 52px;
  font-variant-numeric: tabular-nums;
}

.cm-color-btn {
  flex-direction: column;
  gap: 1px;
  padding: 2px 6px;
}

.cm-color-bar {
  width: 14px;
  height: 2.5px;
  border-radius: 2px;
  display: block;
}

.cm-rec-btn {
  background: var(--danger-soft) !important;
  color: var(--danger) !important;
  font-weight: 600;
}

.cm-rec-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--danger);
  display: inline-block;
  animation: cm-pulse 1.1s infinite;
}

@keyframes cm-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.35; transform: scale(0.82); }
}

/* Color Picker & Mini Popovers */
.cm-swatch-popover {
  width: 212px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cm-swatch-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 6px;
}

.cm-swatch {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  cursor: pointer;
  padding: 0;
  transition: transform 100ms ease, box-shadow 100ms ease;
}

.cm-swatch:hover {
  transform: scale(1.14);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

/* Collapsible Inline Filter / Conditional Formatting Strip */
.cm-sub-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  background: var(--bg-surface-subtle);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
  flex-wrap: wrap;
  font-size: 12px;
}

.cm-strip-input {
  height: 26px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
}

.cm-strip-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.cm-cond-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  font-size: 11px;
  color: var(--text-secondary);
}

/* Sleek 32px Google Sheets Formula Bar */
.cm-formula-bar {
  position: relative;
  height: 32px;
  min-height: 32px;
  display: flex;
  align-items: center;
  background: var(--bg-surface);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
  z-index: 24;
}

.cm-name-box {
  width: 82px;
  min-width: 82px;
  height: 100%;
  padding: 0 10px;
  border-right: 1px solid var(--border-subtle);
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  user-select: none;
  flex-shrink: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cm-fx-badge {
  width: 34px;
  height: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-serif);
  font-style: italic;
  font-weight: 600;
  font-size: 13.5px;
  color: var(--text-muted);
  border-right: 1px solid var(--border-subtle);
  user-select: none;
  flex-shrink: 0;
}

.cm-fx-badge.is-formula {
  color: var(--accent);
}

.cm-formula-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0 10px;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 12.5px;
  outline: none;
}

.cm-formula-input::placeholder {
  color: var(--text-faint);
  font-family: var(--font-sans);
  font-size: 12px;
}

.cm-autocomplete {
  position: absolute;
  top: calc(100% + 4px);
  left: 118px;
  width: min(440px, calc(100% - 132px));
  background: color-mix(in srgb, var(--bg-surface) 94%, transparent);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  border-radius: 10px;
  box-shadow: var(--shadow-md);
  z-index: 70;
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.cm-ac-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 7px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: background var(--transition-fast);
}

.cm-ac-item:hover,
.cm-ac-item.active {
  background: var(--accent-soft);
}

.cm-ac-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cm-ac-sig {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
  color: var(--accent);
}

.cm-ac-cat {
  font-size: 10.5px;
  color: var(--text-muted);
  background: var(--bg-surface-subtle);
  padding: 1px 6px;
  border-radius: var(--radius-pill);
}

.cm-ac-desc {
  font-size: 11.5px;
  color: var(--text-secondary);
}

/* Clear-First, Funny-Second Error Strip */
.cm-error-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  background: var(--danger-soft);
  border-bottom: 1px solid color-mix(in srgb, var(--danger) 20%, transparent);
  font-size: 12px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.cm-err-code {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  color: var(--danger);
  background: var(--bg-surface);
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--danger) 24%, transparent);
}

.cm-err-clear {
  color: var(--text-primary);
  font-weight: 500;
}

.cm-err-quip {
  color: var(--text-muted);
  font-style: italic;
}

/* Main Split Body: Grid + Optional Side Drawer */
.cm-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
  position: relative;
}

.cm-grid-wrap {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  position: relative;
  background: var(--bg-surface);
  outline: none;
  user-select: none;
}

.cm-table {
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
  width: max-content;
  font-size: 13px;
}

/* Sticky Corner, Column Headers & Row Headers */
.cm-corner {
  position: sticky;
  top: 0;
  left: 0;
  z-index: 32;
  width: 44px;
  min-width: 44px;
  height: 26px;
  background: var(--cm-hdr-bg);
  border-right: 1px solid var(--cm-hdr-border);
  border-bottom: 1px solid var(--cm-hdr-border);
  cursor: pointer;
}

.cm-corner::after {
  content: "";
  position: absolute;
  right: 4px;
  bottom: 4px;
  width: 0;
  height: 0;
  border-style: solid;
  border-width: 0 0 8px 8px;
  border-color: transparent transparent var(--border-strong) transparent;
}

.cm-col-hdr {
  position: sticky;
  top: 0;
  z-index: 22;
  height: 26px;
  padding: 0 6px;
  background: var(--cm-hdr-bg);
  color: var(--text-muted);
  font-size: 11.5px;
  font-weight: 500;
  text-align: center;
  border-right: 1px solid var(--cm-hdr-border);
  border-bottom: 1px solid var(--cm-hdr-border);
  cursor: pointer;
  user-select: none;
  transition: background 90ms ease, color 90ms ease;
}

.cm-col-hdr:hover {
  background: linear-gradient(var(--bg-hover), var(--bg-hover)), var(--cm-hdr-bg);
  color: var(--text-primary);
}

.cm-col-hdr.col-selected {
  background: linear-gradient(var(--accent-soft), var(--accent-soft)), var(--cm-hdr-bg);
  color: var(--accent);
  font-weight: 600;
  box-shadow: inset 0 -2px 0 var(--accent);
}

.cm-col-resizer {
  position: absolute;
  top: 0;
  right: -2px;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  z-index: 26;
}

.cm-col-resizer:hover {
  background: var(--accent);
  opacity: 0.55;
}

.cm-row-hdr {
  position: sticky;
  left: 0;
  z-index: 18;
  width: 44px;
  min-width: 44px;
  background: var(--cm-hdr-bg);
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-align: center;
  border-right: 1px solid var(--cm-hdr-border);
  border-bottom: 1px solid var(--cm-hdr-border);
  cursor: pointer;
  user-select: none;
  padding: 0;
}

.cm-row-hdr:hover {
  background: linear-gradient(var(--bg-hover), var(--bg-hover)), var(--cm-hdr-bg);
  color: var(--text-primary);
}

.cm-row-hdr.row-selected {
  background: linear-gradient(var(--accent-soft), var(--accent-soft)), var(--cm-hdr-bg);
  color: var(--accent);
  font-weight: 600;
  box-shadow: inset -2px 0 0 var(--accent);
}

.cm-row-resizer {
  position: absolute;
  left: 0;
  bottom: -2px;
  width: 100%;
  height: 5px;
  cursor: row-resize;
  z-index: 24;
}

.cm-row-resizer:hover {
  background: var(--accent);
  opacity: 0.55;
}

/* Frozen Row 1 */
.cm-row-frozen td.cm-cell,
.cm-row-frozen th.cm-row-hdr {
  position: sticky;
  top: 26px;
  z-index: 15;
  border-bottom: 2px solid var(--border-strong);
}

.cm-row-frozen th.cm-row-hdr {
  z-index: 25;
}

/* Grid Cells */
.cm-cell {
  padding: 0;
  border-right: 1px solid var(--cm-grid-line);
  border-bottom: 1px solid var(--cm-grid-line);
  background: var(--bg-surface);
  color: var(--text-primary);
  cursor: cell;
  position: relative;
  vertical-align: middle;
  overflow: visible;
}

.cm-cell-content {
  width: 100%;
  height: 100%;
  padding: 0 7px;
  display: flex;
  align-items: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-variant-numeric: tabular-nums;
}

.cm-cell-content.align-left {
  justify-content: flex-start;
  text-align: left;
}

.cm-cell-content.align-center {
  justify-content: center;
  text-align: center;
}

.cm-cell-content.align-right {
  justify-content: flex-end;
  text-align: right;
}

.cm-cell-content.wrap-text {
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
  line-height: 1.35;
  padding: 4px 7px;
  align-items: flex-start;
}

.cm-cell-text {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cm-cell-content.wrap-text .cm-cell-text {
  overflow: visible;
  text-overflow: clip;
}

/* Explicit Cell Borders (All & Bottom) */
.cm-cell.border-all {
  box-shadow: inset 0 0 0 1px var(--cm-cell-border-strong);
}

.cm-cell.border-bottom {
  box-shadow: inset 0 -1.5px 0 0 var(--cm-cell-border-strong);
}

/* Selection Range & Active Cell Highlight */
.cm-cell.in-selection::before {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--accent-soft);
  pointer-events: none;
  z-index: 3;
}

.cm-cell.is-active {
  z-index: 12;
}

.cm-cell.sel-corner-br {
  z-index: 14;
}

.cm-cell.is-active::after {
  content: "";
  position: absolute;
  inset: -1px;
  border: 2px solid var(--accent);
  pointer-events: none;
  z-index: 13;
}

.cm-cell.sel-edge-top {
  border-top-color: var(--accent);
}

.cm-sel-frame {
  position: absolute;
  inset: -1px;
  pointer-events: none;
  z-index: 10;
}

.cm-cell.is-error .cm-cell-text {
  color: var(--danger) !important;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
}

/* Inline Direct Cell Editor */
.cm-cell-input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: none;
  background: var(--bg-surface);
  color: var(--text-primary);
  font-family: var(--font-sans);
  font-size: 13px;
  padding: 0 7px;
  margin: 0;
  outline: none;
  z-index: 16;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.10);
}

.cm-cell-input.is-formula {
  font-family: var(--font-mono);
  font-size: 12.5px;
}

/* Iconic Crisp 7x7px Draggable Blue Fill Handle */
.cm-fill-handle {
  position: absolute;
  right: -4px;
  bottom: -4px;
  width: 7px;
  height: 7px;
  background: var(--accent);
  border: 1px solid var(--bg-surface);
  border-radius: 1px;
  cursor: crosshair;
  z-index: 20;
  box-shadow: 0 0 0 0.5px var(--accent);
}

.cm-fill-handle:hover {
  transform: scale(1.2);
}

/* Dashed Overlays: Fill Preview, Formula References, Copy Range */
.cm-overlay-box {
  position: absolute;
  inset: -1px;
  pointer-events: none;
  z-index: 11;
}

/* Bottom Grid "+ Add 50 rows" Bar */
.cm-grid-extend {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px 18px 50px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface);
}

.cm-extend-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 11px;
  border-radius: 7px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--transition-fast), color var(--transition-fast), border-color var(--transition-fast);
}

.cm-extend-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
  border-color: var(--border-strong);
}

.cm-extend-meta {
  font-size: 11.5px;
  color: var(--text-muted);
  margin-left: 4px;
}

/* Fixed Context Menu */
.cm-context-menu {
  position: fixed;
  top: auto;
  left: auto;
  z-index: 95;
  min-width: 218px;
}

/* Right Side Drawer (Charts & Macros) */
.cm-drawer {
  width: 376px;
  max-width: 42vw;
  min-width: 290px;
  border-left: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  flex-shrink: 0;
  z-index: 20;
}

.cm-drawer-hdr {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.cm-drawer-title {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.cm-drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cm-chart-card {
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  background: var(--bg-surface-subtle);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cm-chart-card-hdr {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.cm-chart-title-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  font-weight: 600;
  font-size: 13px;
  color: var(--text-primary);
  outline: none;
}

.cm-chart-title-input:focus {
  border-bottom: 1px solid var(--accent);
}

.cm-chart-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.cm-chart-svg-wrap {
  width: 100%;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  padding: 6px;
}

.cm-chart-svg {
  width: 100%;
  height: auto;
  display: block;
}

.cm-macro-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cm-section-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.cm-starter-grid {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cm-starter-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
}

.cm-starter-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.cm-starter-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.cm-starter-desc {
  font-size: 11px;
  color: var(--text-muted);
}

.cm-script-editor {
  width: 100%;
  min-height: 165px;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.5;
  resize: vertical;
  outline: none;
}

.cm-script-editor:focus {
  border-color: var(--accent);
  background: var(--bg-surface);
}

.cm-trace-box {
  max-height: 145px;
  overflow-y: auto;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  font-family: var(--font-mono);
  font-size: 11px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

/* Clean Bottom Sheet Tabs + Quiet Live Range Stats Footer */
.cm-footer {
  height: 34px;
  min-height: 34px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 12px;
  background: var(--bg-surface-subtle);
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
  user-select: none;
}

.cm-tabs {
  display: flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.cm-tabs::-webkit-scrollbar {
  display: none;
}

.cm-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 11px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.cm-tab:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.cm-tab.active {
  background: var(--bg-surface);
  color: var(--text-primary);
  font-weight: 600;
  box-shadow: var(--shadow-xs), inset 0 -2px 0 var(--accent);
}

.cm-tab-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border-radius: 4px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
}

.cm-tab-close:hover {
  background: var(--bg-active);
  color: var(--danger);
}

.cm-stats {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}

.cm-stat-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.cm-stat-item strong {
  font-family: var(--font-mono);
  font-weight: 600;
  color: var(--text-primary);
}
"##;
