pub const SLIDEWAYS_CSS: &str = r#"
.sw-ico {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  display: inline-block;
}

.sw-ico-sm {
  width: 12px;
  height: 12px;
  flex-shrink: 0;
  display: inline-block;
}

.sw-el-img-svg {
  width: 3.6cqw;
  height: 3.6cqw;
  opacity: 0.55;
}

.sw-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-canvas);
  color: var(--text-primary);
  overflow: hidden;
}

/* Header Insert Icons (Apple Keynote clean center cluster) */
.sw-header-insert {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.sw-header-insert .br-tool-btn {
  height: 30px;
  padding: 0 9px;
  gap: 5px;
  font-size: 12.5px;
  color: var(--text-primary);
}

.sw-play-btn {
  height: 28px;
  padding: 0 11px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 600;
  gap: 5px;
}

/* Contextual 38px Formatting Ribbon */
.sw-ctx-bar {
  justify-content: space-between;
  gap: 8px;
}

.sw-ctx-left,
.sw-ctx-right {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
}

.sw-font-size-stepper {
  display: inline-flex;
  align-items: center;
  border-radius: 6px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  height: 26px;
  overflow: hidden;
}

.sw-font-size-stepper button {
  border: none;
  background: transparent;
  width: 22px;
  height: 100%;
  cursor: pointer;
  color: var(--text-secondary);
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.sw-font-size-stepper button:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.sw-font-size-val {
  min-width: 28px;
  text-align: center;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}

.sw-color-dot-indicator {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1px solid var(--border-strong);
  display: inline-block;
  flex-shrink: 0;
}

.sw-color-popover {
  padding: 10px;
  min-width: 196px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sw-color-popover-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-muted);
}

.sw-img-popover {
  padding: 12px;
  width: 270px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sw-img-url-row {
  display: flex;
  gap: 6px;
}

.sw-theme-popover {
  padding: 10px;
  width: 244px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sw-ctx-hint {
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
}

/* Main Workspace Body (Filmstrip | Stage | Optional Format Inspector) */
.sw-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
  position: relative;
}

/* Left Slide Filmstrip (Apple Keynote Navigator) */
.sw-filmstrip {
  width: 196px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-subtle);
  min-height: 0;
  overflow: hidden;
}

.sw-filmstrip-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  border-bottom: 1px solid var(--border-subtle);
}

.sw-section-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-muted);
}

.sw-thumbs-list {
  flex: 1;
  overflow-y: auto;
  padding: 10px 10px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sw-thumb-row {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 5px 6px 5px 4px;
  border-radius: 9px;
  cursor: pointer;
  transition: background var(--transition-fast);
}

.sw-thumb-row:hover {
  background: var(--bg-hover);
}

.sw-thumb-row.active {
  background: var(--accent-soft);
}

.sw-thumb-num {
  width: 18px;
  text-align: right;
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
  padding-top: 3px;
  flex-shrink: 0;
}

.sw-thumb-row.active .sw-thumb-num {
  color: var(--accent);
  font-weight: 600;
}

.sw-thumb-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sw-thumb-preview {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 6px;
  overflow: hidden;
  border: 1.5px solid var(--border-subtle);
  pointer-events: none;
  box-shadow: var(--shadow-xs);
  transition: border-color var(--transition-fast);
}

.sw-thumb-row.active .sw-thumb-preview {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-ring);
}

.sw-thumb-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 1px;
  opacity: 0;
  transition: opacity var(--transition-fast);
}

.sw-thumb-row:hover .sw-thumb-actions,
.sw-thumb-row.active .sw-thumb-actions {
  opacity: 1;
}

.sw-mini-icon-btn {
  width: 20px;
  height: 20px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 11px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.sw-mini-icon-btn:hover {
  background: var(--bg-surface);
  color: var(--text-primary);
}

.sw-mini-icon-btn:disabled {
  opacity: 0.3;
  cursor: default;
}

/* Center Stage Column — Serene Keynote Canvas */
.sw-stage-col {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-canvas);
}

.sw-stage-viewport {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px 36px;
  overflow: auto;
}

.sw-stage-frame {
  position: relative;
  width: 100%;
  max-width: 900px;
  aspect-ratio: 16 / 9;
  border-radius: 10px;
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.09), 0 0 0 1px var(--border-subtle);
  overflow: hidden;
  user-select: none;
}

[data-theme="dark"] .sw-stage-frame {
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.48), 0 0 0 1px var(--border-subtle);
}

/* Shared 16:9 Slide Surface using CSS container queries for exact proportional typography */
.sw-slide-surface {
  position: relative;
  width: 100%;
  height: 100%;
  container-type: inline-size;
  overflow: hidden;
}

/* Magnetic Snap-to-Center Hairline Alignment Guides */
.sw-snap-guide-v {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--accent);
  opacity: 0.85;
  pointer-events: none;
  z-index: 45;
  box-shadow: 0 0 4px var(--accent-ring);
}

.sw-snap-guide-h {
  position: absolute;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--accent);
  opacity: 0.85;
  pointer-events: none;
  z-index: 45;
  box-shadow: 0 0 4px var(--accent-ring);
}

.sw-el-box {
  position: absolute;
  overflow: visible;
}

.sw-el-interactive {
  cursor: move;
  border-radius: 5px;
  transition: outline-color 110ms ease;
}

.sw-el-interactive.is-placeholder {
  outline: 1px dashed rgba(128, 128, 128, 0.28);
  outline-offset: 2px;
  cursor: text;
}

.sw-el-interactive:hover {
  outline: 1.5px solid color-mix(in srgb, var(--accent) 45%, transparent);
  outline-offset: 2px;
}

.sw-el-interactive.selected {
  outline: 1.5px solid var(--accent);
  outline-offset: 2px;
  z-index: 25;
}

.sw-el-interactive.editing {
  cursor: text;
  outline: 1.5px solid var(--accent);
  outline-offset: 2px;
  z-index: 30;
}

/* 4 Crisp Keynote Corner Resize Handles */
.sw-handle {
  position: absolute;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #ffffff;
  border: 1.8px solid var(--accent);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
  z-index: 35;
}

.sw-handle-nw { left: -6px; top: -6px; cursor: nwse-resize; }
.sw-handle-ne { right: -6px; top: -6px; cursor: nesw-resize; }
.sw-handle-sw { left: -6px; bottom: -6px; cursor: nesw-resize; }
.sw-handle-se { right: -6px; bottom: -6px; cursor: nwse-resize; }

.sw-inline-editor {
  width: 100%;
  height: 100%;
  resize: none;
  border: none;
  outline: none;
  background: transparent;
  border-radius: 4px;
  padding: 2px 4px;
  font: inherit;
  color: inherit;
  text-align: inherit;
  line-height: 1.24;
  letter-spacing: inherit;
  overflow: hidden;
}

.sw-inline-editor::placeholder {
  color: var(--sl-muted);
  opacity: 0.45;
}

/* Element Visuals */
.sw-el-text {
  width: 100%;
  height: 100%;
  line-height: 1.24;
  white-space: pre-wrap;
  word-break: break-word;
  overflow: hidden;
  padding: 2px 4px;
}

.sw-el-placeholder {
  opacity: 0.46;
  font-weight: inherit;
}

.sw-el-placeholder-inner {
  opacity: 0.6;
}

.sw-el-bullets {
  list-style: none;
  margin: 0;
  padding: 2px 4px;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 1.1cqw;
  overflow: hidden;
}

.sw-el-bullets li {
  display: flex;
  align-items: flex-start;
  gap: 1.1cqw;
  line-height: 1.38;
}

.sw-el-bullet-dot {
  width: 0.72cqw;
  height: 0.72cqw;
  border-radius: 50%;
  margin-top: 0.56em;
  flex-shrink: 0;
}

.sw-el-card {
  width: 100%;
  height: 100%;
  border-radius: 1.4cqw;
  padding: 1.6cqw 1.8cqw;
  white-space: pre-wrap;
  line-height: 1.45;
  overflow: hidden;
}

.sw-el-pill {
  width: 100%;
  height: 100%;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 1.6cqw;
  letter-spacing: 0.05em;
  white-space: nowrap;
  overflow: hidden;
}

.sw-el-circle {
  width: 100%;
  height: 100%;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1.2cqw;
  text-align: center;
  overflow: hidden;
}

.sw-el-arrow {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.sw-el-arrow-svg {
  width: 100%;
  height: 100%;
}

.sw-el-arrow-label {
  position: absolute;
  padding-right: 18%;
  font-weight: 600;
  white-space: nowrap;
}

.sw-el-metric {
  width: 100%;
  height: 100%;
  border-radius: 1.6cqw;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 1.6cqw;
  gap: 0.8cqw;
  overflow: hidden;
}

.sw-el-metric-val {
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.03em;
}

.sw-el-metric-sub {
  font-size: 1.85cqw;
  font-weight: 500;
  text-align: center;
  line-height: 1.3;
}

.sw-el-table-wrap {
  width: 100%;
  height: 100%;
  border-radius: 1.1cqw;
  padding: 0.8cqw;
  overflow: hidden;
}

.sw-el-table {
  width: 100%;
  height: 100%;
  border-collapse: collapse;
  font-size: inherit;
}

.sw-el-table th,
.sw-el-table td {
  border: 1px solid var(--sl-border);
  padding: 0.55cqw 0.85cqw;
  text-align: left;
}

.sw-el-table th {
  background: var(--sl-surface);
  font-weight: 600;
}

.sw-el-table-input {
  width: 100%;
  height: 100%;
  border: none;
  outline: none;
  background: transparent;
  font: inherit;
  color: inherit;
  padding: 0;
}

.sw-el-chart-wrap {
  width: 100%;
  height: 100%;
  border-radius: 1.4cqw;
  padding: 1.1cqw;
  display: flex;
  align-items: center;
  justify-content: center;
}

.sw-chart-svg {
  width: 100%;
  height: 100%;
}

.sw-el-img-wrap {
  width: 100%;
  height: 100%;
  border-radius: 1.2cqw;
  overflow: hidden;
}

.sw-el-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.sw-el-img-empty {
  width: 100%;
  height: 100%;
  border-radius: 1.2cqw;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.6cqw;
  font-size: 1.45cqw;
}

.sw-el-img-upload-btn {
  margin-top: 0.5cqw;
  padding: 0.45cqw 1.1cqw;
  border-radius: 999px;
  border: 1px solid var(--sl-border);
  background: rgba(255, 255, 255, 0.85);
  color: #1d1d1f;
  font-size: 1.25cqw;
  font-weight: 500;
  cursor: pointer;
}

.sw-slide-page-badge {
  position: absolute;
  right: 2.1cqw;
  bottom: 1.5cqw;
  font-size: 1.2cqw;
  opacity: 0.45;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

/* Collapsible Bottom Speaker Notes Drawer */
.sw-notes-drawer {
  background: var(--bg-surface);
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.sw-notes-toggle {
  width: 100%;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.sw-notes-toggle:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.sw-notes-body {
  padding: 2px 16px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sw-notes-textarea {
  min-height: 64px;
  max-height: 120px;
  resize: vertical;
  font-size: 13px;
  border-color: var(--border-subtle);
  background: var(--bg-surface-subtle);
}

/* Collapsible Right Apple Keynote Format Inspector */
.sw-inspector {
  width: 264px;
  flex-shrink: 0;
  background: var(--bg-surface);
  border-left: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.sw-insp-topbar {
  height: 38px;
  padding: 0 10px 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.sw-insp-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.sw-insp-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.sw-insp-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.sw-insp-section {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.sw-insp-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sw-insp-val {
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
}

.sw-text-link {
  border: none;
  background: transparent;
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  padding: 0;
}

.sw-text-link:hover {
  text-decoration: underline;
}

.sw-insp-textarea {
  min-height: 74px;
  font-size: 12.5px;
  line-height: 1.45;
  resize: vertical;
}

.sw-slider {
  width: 100%;
  accent-color: var(--accent);
}

.sw-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sw-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.sw-geo-field {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--text-muted);
}

.sw-geo-field span {
  width: 14px;
  text-align: center;
  font-weight: 500;
}

.sw-swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.sw-swatch {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1.5px solid var(--border-strong);
  cursor: pointer;
  padding: 0;
  transition: transform 100ms ease;
}

.sw-swatch:hover {
  transform: scale(1.12);
}

.sw-swatch.active {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.sw-theme-card {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  cursor: pointer;
  text-align: left;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  transition: border-color var(--transition-fast), background var(--transition-fast);
}

.sw-theme-card:hover {
  border-color: var(--border-strong);
}

.sw-theme-card.active {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.sw-theme-chip {
  width: 28px;
  height: 18px;
  border-radius: 5px;
  border: 1px solid rgba(128, 128, 128, 0.25);
  position: relative;
  flex-shrink: 0;
  overflow: hidden;
}

.sw-theme-chip-dot {
  position: absolute;
  right: 3px;
  bottom: 3px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.sw-chart-editor-row {
  display: grid;
  grid-template-columns: 1fr 64px 22px;
  gap: 4px;
  align-items: center;
}

.sw-table-editor-row {
  display: flex;
  gap: 4px;
}

.sw-mini-input {
  height: 28px;
  padding: 3px 7px;
  font-size: 12px;
}

/* Full-Screen Presenter Mode */
.sw-presenter {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: #0a0a0c;
  color: #f5f5f7;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.sw-presenter.sw-laser-cursor {
  cursor: none;
}

.sw-presenter-stage-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 32px 16px;
}

.sw-presenter-frame {
  width: min(94vw, calc((100vh - 96px) * 16 / 9));
  aspect-ratio: 16 / 9;
  border-radius: 10px;
  overflow: hidden;
  box-shadow: 0 32px 96px rgba(0, 0, 0, 0.65);
}

@keyframes swFadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes swSlideNext {
  from { opacity: 0; transform: translateX(48px); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes swSlidePrev {
  from { opacity: 0; transform: translateX(-48px); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes swZoomIn {
  from { opacity: 0; transform: scale(0.93); }
  to { opacity: 1; transform: scale(1); }
}
@keyframes swSpinIn {
  from { opacity: 0; transform: scale(0.82) rotate(-6deg); }
  to { opacity: 1; transform: scale(1) rotate(0deg); }
}

.sw-tr-fade { animation: swFadeIn 320ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
.sw-tr-slide-next { animation: swSlideNext 320ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
.sw-tr-slide-prev { animation: swSlidePrev 320ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
.sw-tr-zoom { animation: swZoomIn 320ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
.sw-tr-spin { animation: swSpinIn 400ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }

.sw-laser-dot {
  position: fixed;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: radial-gradient(circle, #ffffff 0%, #ff2a2a 42%, rgba(255, 25, 25, 0) 75%);
  box-shadow: 0 0 18px 6px rgba(255, 32, 32, 0.72);
  transform: translate(-50%, -50%);
  pointer-events: none;
  z-index: 10020;
}

.sw-presenter-progress {
  height: 2px;
  background: rgba(255, 255, 255, 0.12);
  flex-shrink: 0;
}

.sw-presenter-progress-fill {
  height: 100%;
  background: var(--accent);
  transition: width 240ms ease;
}

.sw-presenter-hud {
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 20px;
  background: rgba(18, 18, 20, 0.92);
  backdrop-filter: blur(14px);
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  flex-shrink: 0;
}

.sw-hud-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

.sw-hud-title {
  font-weight: 600;
  font-size: 13px;
  max-width: 240px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sw-hud-counter {
  font-size: 12px;
  color: #a1a1a6;
  font-variant-numeric: tabular-nums;
}

.sw-hud-timer {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  font-family: var(--font-mono);
  font-size: 12px;
  color: #e5e5ea;
}

.sw-hud-mini-btn {
  border: none;
  background: transparent;
  color: #a1a1a6;
  cursor: pointer;
  padding: 2px 3px;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.sw-hud-mini-btn:hover {
  color: #ffffff;
}

.sw-hud-btn {
  height: 30px;
  padding: 0 11px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.08);
  color: #f5f5f7;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}

.sw-hud-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.16);
}

.sw-hud-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.sw-hud-btn-active {
  background: var(--accent);
  border-color: var(--accent);
}

.sw-hud-btn-laser {
  background: #dc2626;
  border-color: #ef4444;
}

.sw-hud-btn-exit {
  background: rgba(239, 68, 68, 0.16);
  border-color: rgba(239, 68, 68, 0.36);
  color: #fecaca;
}

.sw-presenter-notes {
  position: fixed;
  right: 24px;
  bottom: 68px;
  width: 360px;
  max-width: calc(100vw - 48px);
  background: rgba(24, 24, 26, 0.94);
  backdrop-filter: blur(18px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  padding: 14px 16px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.52);
  z-index: 10010;
}

.sw-presenter-notes-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #a1a1a6;
  margin-bottom: 8px;
}

.sw-presenter-notes-body {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.55;
  color: #f5f5f7;
  white-space: pre-wrap;
}

.sw-presenter-next {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.10);
  font-size: 12.5px;
  color: #d1d1d6;
}

.sw-presenter-next-lbl {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #8e8e93;
  font-weight: 600;
}

@media (max-width: 1024px) {
  .sw-filmstrip {
    width: 158px;
  }
  .sw-inspector {
    width: 236px;
  }
  .sw-stage-viewport {
    padding: 16px 18px;
  }
}

@media print {
  .br-app-header, .sw-ctx-bar, .sw-filmstrip, .sw-inspector, .sw-notes-drawer {
    display: none !important;
  }
  .sw-body {
    display: block !important;
  }
  .sw-stage-frame {
    max-width: 100% !important;
    box-shadow: none !important;
  }
}
"#;
