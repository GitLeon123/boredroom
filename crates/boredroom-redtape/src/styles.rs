pub const REDTAPE_CSS: &str = r#"
.rt-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-canvas);
}

.rt-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.rt-sidebar {
  width: 244px;
  flex-shrink: 0;
  border-right: 1px solid var(--border-subtle);
  background: var(--bg-sidebar);
  display: flex;
  flex-direction: column;
  padding: 12px 10px;
  gap: 8px;
  overflow-y: auto;
}

.rt-sidebar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 6px 4px;
}

.rt-sidebar-label {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-muted);
}

.rt-form-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 8px;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
  transition: background var(--transition-fast);
}

.rt-form-item:hover {
  background: var(--bg-hover);
}

.rt-form-item.active {
  background: var(--bg-surface);
  box-shadow: var(--shadow-xs);
}

.rt-form-item-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rt-form-item-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-muted);
  padding-left: 14px;
}

.rt-form-item-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  opacity: 0;
  transition: opacity var(--transition-fast);
}

.rt-form-item:hover .rt-form-item-actions,
.rt-form-item.active .rt-form-item-actions {
  opacity: 1;
}

.rt-studio {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.rt-canvas {
  flex: 1;
  overflow-y: auto;
  padding: 32px 24px 80px;
}

.rt-centered {
  max-width: 680px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.rt-centered-wide {
  max-width: 840px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.rt-banner-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 14px;
  overflow: hidden;
  box-shadow: var(--shadow-xs);
}

.rt-accent-stripe {
  height: 3px;
  width: 100%;
}

.rt-title-input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-family: var(--font-display);
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.025em;
  line-height: 1.25;
  padding: 2px 0;
  outline: none;
}

.rt-title-input::placeholder {
  color: var(--text-faint);
}

.rt-desc-input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 14px;
  line-height: 1.5;
  padding: 2px 0;
  resize: none;
  outline: none;
}

.rt-desc-input::placeholder {
  color: var(--text-faint);
}

.rt-q-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  padding: 18px 20px;
  box-shadow: var(--shadow-xs);
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
}

.rt-q-card:focus-within {
  border-color: var(--border-strong);
}

.rt-q-card.invalid {
  border-color: var(--danger);
  box-shadow: 0 0 0 2px var(--danger-soft);
}

.rt-q-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.rt-q-index {
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  min-width: 18px;
}

.rt-q-prompt-input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
  padding: 3px 0;
  outline: none;
}

.rt-q-prompt-input::placeholder {
  color: var(--text-faint);
  font-weight: 400;
}

.rt-q-helper-input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  padding: 1px 0;
  outline: none;
}

.rt-q-helper-input::placeholder {
  color: var(--text-faint);
}

.rt-q-preview-line {
  height: 32px;
  border-bottom: 1px dashed var(--border-strong);
  display: flex;
  align-items: center;
  font-size: 13px;
  color: var(--text-faint);
  user-select: none;
}

.rt-add-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 4px 2px;
}

.rt-hint-row {
  font-size: 12.5px;
  color: var(--text-muted);
  text-align: center;
  padding-top: 8px;
}

.rt-option-choice {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 13px;
  border-radius: 9px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  cursor: pointer;
  font-size: 13.5px;
  transition: border-color var(--transition-fast), background var(--transition-fast);
}

.rt-option-choice:hover {
  border-color: var(--border-strong);
}

.rt-option-choice.selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  font-weight: 500;
}

.rt-stars {
  display: flex;
  gap: 8px;
}

.rt-star-btn {
  width: 40px;
  height: 40px;
  border-radius: 9px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  font-size: 18px;
  cursor: pointer;
  color: var(--text-faint);
  transition: transform var(--transition-fast), color var(--transition-fast), border-color var(--transition-fast), background var(--transition-fast);
}

.rt-star-btn:hover {
  transform: scale(1.06);
  border-color: var(--border-strong);
}

.rt-star-btn.lit {
  color: #D97706;
  border-color: color-mix(in srgb, #D97706 45%, transparent);
  background: rgba(217, 119, 6, 0.11);
}

.rt-err-box {
  background: var(--danger-soft);
  border-left: 2px solid var(--danger);
  border-radius: 6px;
  padding: 7px 10px;
  font-size: 12.5px;
}

.rt-err-clear {
  color: var(--danger);
  font-weight: 500;
}

.rt-err-quip {
  color: var(--text-muted);
  font-style: italic;
  font-size: 11.5px;
  margin-top: 2px;
}

.rt-kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
}

.rt-kpi {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 11px;
  padding: 13px 15px;
  box-shadow: var(--shadow-xs);
}

.rt-kpi-val {
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.02em;
  margin-top: 2px;
  color: var(--text-primary);
}

.rt-progress-track {
  height: 3px;
  border-radius: var(--radius-pill);
  background: var(--border-subtle);
  overflow: hidden;
}

.rt-progress-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  transition: width 200ms ease;
}

.rt-logic-box {
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rt-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: 11px;
  overflow: hidden;
  font-size: 12.5px;
}

.rt-table th {
  text-align: left;
  padding: 9px 12px;
  background: var(--bg-surface-subtle);
  border-bottom: 1px solid var(--border-subtle);
  color: var(--text-muted);
  font-weight: 500;
  font-size: 12px;
}

.rt-table td {
  padding: 9px 12px;
  border-bottom: 1px solid var(--border-subtle);
  vertical-align: top;
}

.rt-table tr:last-child td {
  border-bottom: none;
}

.rt-share-pop {
  width: 300px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.rt-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

@media (max-width: 820px) {
  .rt-sidebar {
    width: 204px;
  }
  .rt-canvas {
    padding: 20px 14px 64px;
  }
}
"#;
