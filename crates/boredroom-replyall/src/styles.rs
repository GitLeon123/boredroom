//! Scoped `.ra-*` styles for ReplyAll — calm Apple Mail + Notion aesthetic
//! built directly on shared Boredroom CSS tokens for effortless Light & Dark parity.

pub const REPLYALL_CSS: &str = r#"
.ra-shell {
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

/* Header Search Field (Apple Mail Center Slot) */
.ra-header-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  width: clamp(200px, 28vw, 356px);
}

.ra-header-search-input {
  width: 100%;
  height: 30px;
  padding: 0 28px 0 30px;
  border-radius: 8px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
  transition: background var(--transition-fast), border-color var(--transition-fast), box-shadow var(--transition-fast);
}

.ra-header-search-input::placeholder {
  color: var(--text-muted);
}

.ra-header-search-input:hover {
  border-color: var(--border-strong);
}

.ra-header-search-input:focus {
  background: var(--bg-surface);
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
}

.ra-search-icon {
  position: absolute;
  left: 9px;
  color: var(--text-muted);
  pointer-events: none;
  display: inline-flex;
  align-items: center;
}

.ra-search-clear {
  position: absolute;
  right: 5px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.ra-search-clear:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.ra-hdr-count {
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 1px 5px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent);
  line-height: 1.3;
}

/* 3-Pane Apple Mail Workspace */
.ra-root {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 214px 332px minmax(0, 1fr);
  width: 100%;
  background: var(--bg-app);
  overflow: hidden;
  position: relative;
}

/* Column 1: Mailboxes & Labels Sidebar */
.ra-rail {
  display: flex;
  flex-direction: column;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-subtle);
  padding: 12px 8px;
  gap: 14px;
  min-height: 0;
  overflow-y: auto;
  user-select: none;
}

.ra-rail-section {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.ra-rail-heading {
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.01em;
  color: var(--text-muted);
  padding: 2px 10px 5px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ra-nav-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 450;
  cursor: pointer;
  text-align: left;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.ra-nav-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.ra-nav-btn.active {
  background: var(--bg-active);
  color: var(--text-primary);
  font-weight: 600;
}

.ra-nav-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.ra-nav-icon {
  width: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  flex-shrink: 0;
}

.ra-nav-btn.active .ra-nav-icon {
  color: var(--accent);
}

.ra-nav-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ra-label-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

.ra-count {
  font-size: 11.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  flex-shrink: 0;
}

.ra-count-accent {
  color: var(--accent);
  font-weight: 600;
}

/* Column 2: Hairline-Separated Thread List */
.ra-list-col {
  display: flex;
  flex-direction: column;
  background: var(--bg-surface);
  border-right: 1px solid var(--border-subtle);
  min-height: 0;
  overflow: hidden;
}

.ra-list-header {
  height: 40px;
  min-height: 40px;
  padding: 0 10px 0 14px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.ra-list-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 7px;
  min-width: 0;
}

.ra-list-title {
  font-weight: 600;
  font-size: 13.5px;
  letter-spacing: -0.014em;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ra-list-count {
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  flex-shrink: 0;
}

.ra-list-filters {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.ra-search-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 14px;
  font-size: 11.5px;
  color: var(--text-secondary);
  background: var(--bg-surface-subtle);
  border-bottom: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.ra-thread-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.ra-thread-row-wrap {
  padding: 2px 6px;
  position: relative;
}

.ra-thread-row-wrap::after {
  content: "";
  position: absolute;
  left: 24px;
  right: 14px;
  bottom: 0;
  height: 1px;
  background: var(--border-subtle);
  pointer-events: none;
}

.ra-thread-row-wrap:last-child::after,
.ra-thread-row-wrap.is-selected::after {
  opacity: 0;
}

.ra-thread-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 9px 10px 9px 14px;
  border-radius: 7px;
  background: transparent;
  cursor: pointer;
  text-align: left;
  position: relative;
  transition: background var(--transition-fast);
}

.ra-thread-item:hover {
  background: var(--bg-hover);
}

.ra-thread-item.selected {
  background: var(--accent-soft);
}

.ra-unread-dot {
  position: absolute;
  left: 5px;
  top: 14px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
}

.ra-thread-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.ra-thread-sender-wrap {
  display: flex;
  align-items: baseline;
  gap: 5px;
  min-width: 0;
  flex: 1;
}

.ra-thread-sender {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ra-thread-item.unread .ra-thread-sender {
  font-weight: 650;
  color: var(--text-primary);
}

.ra-thread-time {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  flex-shrink: 0;
}

.ra-thread-subject-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ra-thread-subject {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
}

.ra-thread-item.unread .ra-thread-subject {
  font-weight: 600;
}

.ra-star-btn {
  border: none;
  background: transparent;
  color: var(--text-faint);
  cursor: pointer;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  opacity: 0.55;
  transition: color var(--transition-fast), opacity var(--transition-fast), background var(--transition-fast);
}

.ra-thread-item:hover .ra-star-btn,
.ra-star-btn.starred {
  opacity: 1;
}

.ra-star-btn:hover {
  color: var(--warning);
  background: var(--bg-hover);
}

.ra-star-btn.starred {
  color: var(--warning);
}

.ra-thread-snippet {
  font-size: 12px;
  line-height: 1.42;
  color: var(--text-muted);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.ra-thread-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 2px;
}

.ra-meta-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  font-weight: 500;
  color: var(--text-muted);
}

.ra-meta-warn {
  color: var(--warning);
}

.ra-list-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 36px 20px;
  gap: 6px;
  color: var(--text-muted);
}

.ra-list-empty-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-secondary);
}

.ra-list-empty-sub {
  font-size: 12px;
  color: var(--text-muted);
  max-width: 220px;
}

.ra-kbd-footer {
  padding: 6px 12px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-sidebar);
  font-size: 10.5px;
  color: var(--text-muted);
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  align-items: center;
  flex-shrink: 0;
}

.ra-kbd-pair {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.ra-kbd-mini {
  font-family: var(--font-mono);
  font-size: 9.5px;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
}

/* Column 3: Calm Reading Pane */
.ra-reader {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--bg-app);
  overflow: hidden;
}

.ra-reader-bar {
  height: 40px;
  min-height: 40px;
  justify-content: space-between;
  padding: 0 14px;
  background: var(--bg-app);
  overflow: visible;
}

.ra-reader-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 32px 36px;
}

.ra-reader-inner {
  width: 100%;
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.ra-reader-head {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border-subtle);
}

.ra-reader-subject {
  margin: 0;
  font-family: var(--font-display);
  font-size: 21px;
  font-weight: 600;
  letter-spacing: -0.024em;
  line-height: 1.28;
  color: var(--text-primary);
}

.ra-reader-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ra-label-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border-radius: var(--radius-pill);
  font-size: 11.5px;
  font-weight: 500;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
}

.ra-label-remove {
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  padding: 0 1px;
  font-size: 12px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
}

.ra-label-remove:hover {
  color: var(--danger);
}

.ra-label-select {
  height: 24px;
  padding: 0 20px 0 8px;
  font-size: 11.5px;
  color: var(--text-muted);
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-subtle);
  background: transparent;
}

.ra-blast-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 13px;
  border-radius: var(--radius-sm);
  background: var(--warning-soft);
  border: 1px solid color-mix(in srgb, var(--warning) 24%, transparent);
  font-size: 12.5px;
  color: var(--text-primary);
}

.ra-msg-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ra-msg-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ra-msg-card.outgoing {
  background: var(--bg-surface-subtle);
}

.ra-msg-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.ra-msg-author {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.ra-msg-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: var(--bg-active);
  color: var(--text-primary);
  font-weight: 600;
  font-size: 11.5px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.ra-msg-card.outgoing .ra-msg-avatar {
  background: var(--accent-soft);
  color: var(--accent);
}

.ra-msg-from {
  font-weight: 600;
  font-size: 13.5px;
  color: var(--text-primary);
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
}

.ra-msg-email {
  font-weight: 400;
  font-size: 12px;
  color: var(--text-muted);
}

.ra-msg-sent-tag {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--accent);
  background: var(--accent-soft);
  padding: 0 6px;
  border-radius: var(--radius-pill);
}

.ra-msg-addrs {
  font-size: 12px;
  color: var(--text-muted);
  word-break: break-word;
  margin-top: 1px;
}

.ra-msg-time {
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  flex-shrink: 0;
}

.ra-msg-body {
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 14px;
  line-height: 1.65;
  color: var(--text-primary);
}

.ra-attachments-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ra-attachments-heading {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-muted);
}

.ra-attachments-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ra-att-card {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  cursor: pointer;
  transition: border-color var(--transition-fast), background var(--transition-fast);
}

.ra-att-card:hover {
  border-color: var(--border-strong);
  background: var(--bg-surface-subtle);
}

.ra-reply-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 10px 20px;
  background: var(--bg-app);
  border-top: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.ra-btn-warn {
  color: var(--warning);
}

.ra-btn-warn:hover {
  background: var(--warning-soft);
  color: var(--warning);
}

.ra-btn-danger-ghost {
  color: var(--text-secondary);
}

.ra-btn-danger-ghost:hover {
  background: var(--danger-soft);
  color: var(--danger);
}

/* Serene Inbox Zero Empty State */
.ra-zero-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 48px 28px;
  gap: 10px;
}

.ra-zero-icon {
  width: 52px;
  height: 52px;
  border-radius: 14px;
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  color: var(--text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 4px;
}

.ra-zero-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 600;
  letter-spacing: -0.02em;
  color: var(--text-primary);
}

.ra-zero-sub {
  margin: 0;
  font-size: 13px;
  color: var(--text-muted);
  max-width: 340px;
  line-height: 1.5;
}

.ra-zero-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

/* Dramatic Reply All Safeguard Modal */
.ra-safeguard-modal {
  width: 540px;
  max-width: calc(100vw - 32px);
}

.ra-safeguard-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 24px 24px 16px;
  gap: 10px;
}

.ra-safeguard-emblem {
  width: 52px;
  height: 52px;
  border-radius: 14px;
  background: var(--danger-soft);
  border: 1px solid color-mix(in srgb, var(--danger) 24%, transparent);
  color: var(--danger);
  display: flex;
  align-items: center;
  justify-content: center;
}

.ra-safeguard-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 18px;
  font-weight: 650;
  letter-spacing: -0.02em;
}

.ra-safeguard-headline {
  margin: 0;
  font-size: 14px;
  font-weight: 550;
  color: var(--text-primary);
  line-height: 1.45;
}

.ra-safeguard-sub {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-muted);
  max-width: 400px;
}

.ra-risk-box {
  margin: 0 22px;
  padding: 12px 14px;
  border-radius: var(--radius-sm);
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ra-risk-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 600;
}

.ra-risk-track {
  height: 6px;
  border-radius: var(--radius-pill);
  background: var(--bg-active);
  overflow: hidden;
}

.ra-risk-fill {
  height: 100%;
  border-radius: var(--radius-pill);
  background: linear-gradient(90deg, var(--warning), var(--danger));
}

.ra-recipient-preview {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  max-height: 76px;
  overflow-y: auto;
}

.ra-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 500;
  background: var(--bg-surface);
  color: var(--text-secondary);
  border: 1px solid var(--border-subtle);
}

.ra-safeguard-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 16px 22px 20px;
  flex-wrap: wrap;
}

.ra-safeguard-actions-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.ra-icon-inline {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

/* Compose Modal */
.ra-compose-modal {
  width: 640px;
  max-width: calc(100vw - 32px);
  max-height: 84vh;
}

.ra-form-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ra-form-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-secondary);
}

.ra-compose-textarea {
  min-height: 170px;
  resize: vertical;
  line-height: 1.55;
}

.ra-hoard-picker {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 180px;
  overflow-y: auto;
}

.ra-hoard-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 9px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: var(--bg-surface);
  cursor: pointer;
  text-align: left;
  font-size: 12.5px;
  transition: border-color var(--transition-fast), background var(--transition-fast);
}

.ra-hoard-item:hover {
  border-color: var(--border-strong);
  background: var(--bg-hover);
}

.ra-compose-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 12px 18px 14px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
}

/* Rules Studio Modal */
.ra-rules-modal {
  width: 640px;
  max-width: calc(100vw - 32px);
  max-height: 82vh;
}

.ra-rule-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
}

.ra-rule-form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.ra-hidden-file {
  display: none;
}

@media (max-width: 1020px) {
  .ra-root {
    grid-template-columns: 184px 280px minmax(0, 1fr);
  }
}

@media (max-width: 780px) {
  .ra-root {
    grid-template-columns: 1fr;
    grid-template-rows: auto 220px minmax(0, 1fr);
  }
  .ra-rail {
    border-right: none;
    border-bottom: 1px solid var(--border-subtle);
    flex-direction: row;
    flex-wrap: wrap;
  }
  .ra-header-search-wrap {
    width: 160px;
  }
}
"#;
