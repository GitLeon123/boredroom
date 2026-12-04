//! Scoped `.ob-*` styles for Overbook — calm Apple Calendar + Notion Calendar aesthetic
//! built on shared Boredroom CSS tokens for cohesive Light and Dark theme parity.

pub const OVERBOOK_CSS: &str = r#"
.ob-shell {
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

/* Header Center Slot (Prev / Today / Next + Period Title + Apple Segmented Switch) */
.ob-header-center {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.ob-nav-group {
  display: inline-flex;
  align-items: center;
  gap: 1px;
}

.ob-nav-arrow {
  width: 26px;
  min-width: 26px;
  padding: 0;
}

.ob-today-btn {
  padding: 0 9px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
}

.ob-header-period {
  font-family: var(--font-display);
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  padding: 0 2px;
}

/* 2-Pane Calendar Workspace */
.ob-root {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 248px minmax(0, 1fr);
  width: 100%;
  background: var(--bg-app);
  overflow: hidden;
  position: relative;
}

/* Left Sidebar: Mini-Month + Calendars + Day Agenda */
.ob-sidebar {
  display: flex;
  flex-direction: column;
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-subtle);
  padding: 14px 12px;
  gap: 16px;
  min-height: 0;
  overflow-y: auto;
  user-select: none;
}

.ob-mini-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: 10px 10px 8px;
}

.ob-mini-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  padding: 0 2px;
}

.ob-mini-title {
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: -0.012em;
  color: var(--text-primary);
}

.ob-mini-nav {
  display: flex;
  gap: 2px;
}

.ob-mini-nav-btn {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.ob-mini-nav-btn:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.ob-mini-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 1px;
  text-align: center;
}

.ob-mini-dow {
  font-size: 10px;
  font-weight: 500;
  color: var(--text-muted);
  padding: 2px 0 5px;
}

.ob-mini-day {
  position: relative;
  height: 27px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 11.5px;
  font-weight: 450;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  transition: background var(--transition-fast), color var(--transition-fast);
}

.ob-mini-day:hover {
  background: var(--bg-hover);
}

.ob-mini-day.other-month {
  color: var(--text-faint);
}

.ob-mini-day.today {
  color: var(--accent);
  font-weight: 700;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent);
}

.ob-mini-day.selected {
  background: var(--accent);
  color: var(--accent-on);
  font-weight: 600;
  box-shadow: none;
}

.ob-mini-dot {
  position: absolute;
  bottom: 2px;
  width: 3.5px;
  height: 3.5px;
  border-radius: 50%;
  background: var(--accent);
}

.ob-mini-day.selected .ob-mini-dot {
  background: var(--accent-on);
}

.ob-mini-dot.conflict {
  background: var(--danger);
}

.ob-section-label {
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.01em;
  color: var(--text-muted);
  padding: 0 4px 5px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ob-cat-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.ob-cat-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 28px;
  padding: 0 6px;
  border-radius: 6px;
  border: none;
  background: transparent;
  cursor: pointer;
  width: 100%;
  text-align: left;
  color: var(--text-secondary);
  font-size: 12.5px;
  transition: background var(--transition-fast), color var(--transition-fast), opacity var(--transition-fast);
}

.ob-cat-row:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.ob-cat-row.muted {
  opacity: 0.45;
}

.ob-cat-check {
  width: 13px;
  height: 13px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  flex-shrink: 0;
}

.ob-cat-count {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}

.ob-agenda-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ob-agenda-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-left-width: 3px;
  cursor: pointer;
  text-align: left;
  transition: border-color var(--transition-fast), background var(--transition-fast);
}

.ob-agenda-card:hover {
  border-color: var(--border-strong);
  background: var(--bg-surface-subtle);
}

.ob-agenda-title {
  font-size: 12.5px;
  font-weight: 550;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ob-agenda-meta {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ob-agenda-empty {
  padding: 14px 8px;
  text-align: center;
  font-size: 12px;
  color: var(--text-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.ob-agenda-empty-title {
  font-weight: 500;
  color: var(--text-secondary);
}

/* Main Calendar Column */
.ob-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--bg-app);
}

/* Automatic Conflict Detection Banner (only visible when overlaps exist) */
.ob-conflict-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 16px;
  background: var(--danger-soft);
  border-bottom: 1px solid color-mix(in srgb, var(--danger) 22%, transparent);
  flex-shrink: 0;
}

.ob-conflict-text {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  min-width: 0;
}

.ob-conflict-btn {
  background: var(--danger);
  border-color: transparent;
  color: #ffffff;
  flex-shrink: 0;
  font-weight: 550;
}

.ob-conflict-btn:hover {
  background: color-mix(in srgb, var(--danger) 88%, #000000);
  color: #ffffff;
  border-color: transparent;
}

.ob-icon-inline {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.ob-conflict-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  background: var(--danger);
  color: #ffffff;
  font-size: 10.5px;
  font-weight: 600;
  flex-shrink: 0;
}

/* Week & Day Time Grid */
.ob-grid-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.ob-day-headers {
  display: grid;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-app);
  flex-shrink: 0;
  padding-right: 7px;
}

.ob-day-headers.week {
  grid-template-columns: 56px repeat(7, minmax(0, 1fr));
}

.ob-day-headers.day {
  grid-template-columns: 56px 1fr;
}

.ob-gutter-head {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 7px;
  font-size: 10px;
  font-weight: 500;
  color: var(--text-faint);
  border-right: 1px solid var(--border-subtle);
}

.ob-day-col-head {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 8px 6px;
  border-right: 1px solid var(--border-subtle);
  cursor: pointer;
  transition: background var(--transition-fast);
}

.ob-day-col-head:last-child {
  border-right: none;
}

.ob-day-col-head:hover {
  background: var(--bg-hover);
}

.ob-day-dow {
  font-size: 10.5px;
  font-weight: 500;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
}

.ob-day-col-head.today .ob-day-dow {
  color: var(--accent);
  font-weight: 600;
}

.ob-day-num {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}

.ob-day-col-head.today .ob-day-num {
  background: var(--accent);
  color: var(--accent-on);
}

.ob-day-col-head.selected:not(.today) .ob-day-num {
  background: var(--accent-soft);
  color: var(--accent);
}

.ob-day-conflict-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--danger-soft);
  color: var(--danger);
}

/* All-Day strip */
.ob-allday-row {
  display: grid;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
  flex-shrink: 0;
  padding-right: 7px;
}

.ob-allday-row.week {
  grid-template-columns: 56px repeat(7, minmax(0, 1fr));
}

.ob-allday-row.day {
  grid-template-columns: 56px 1fr;
}

.ob-allday-gutter {
  font-size: 10px;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  justify-content: center;
  border-right: 1px solid var(--border-subtle);
  padding: 4px 2px;
}

.ob-allday-cell {
  padding: 4px;
  border-right: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-height: 28px;
}

.ob-allday-cell:last-child {
  border-right: none;
}

.ob-allday-pill {
  border: none;
  border-radius: 5px;
  padding: 2px 7px;
  font-size: 11px;
  font-weight: 600;
  color: #ffffff;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Scrollable Time Canvas */
.ob-time-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  position: relative;
  padding-top: 10px;
}

.ob-time-grid {
  display: grid;
  position: relative;
}

.ob-time-grid.week {
  grid-template-columns: 56px repeat(7, minmax(0, 1fr));
}

.ob-time-grid.day {
  grid-template-columns: 56px 1fr;
}

.ob-time-gutter {
  border-right: 1px solid var(--border-subtle);
  position: relative;
  user-select: none;
}

.ob-hour-label {
  height: 60px;
  padding-right: 8px;
  text-align: right;
  font-size: 10.5px;
  font-weight: 450;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  transform: translateY(-7px);
}

.ob-day-column {
  position: relative;
  border-right: 1px solid var(--border-subtle);
}

.ob-day-column:last-child {
  border-right: none;
}

.ob-day-column.today-col {
  background: color-mix(in srgb, var(--accent) 2.5%, transparent);
}

.ob-hour-slot {
  height: 60px;
  border-bottom: 1px solid var(--border-subtle);
  cursor: pointer;
  transition: background var(--transition-fast);
  position: relative;
}

.ob-hour-slot::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  border-top: 1px dashed color-mix(in srgb, var(--border-subtle) 50%, transparent);
  pointer-events: none;
}

.ob-hour-slot:hover {
  background: var(--bg-hover);
}

.ob-now-line {
  position: absolute;
  left: 0;
  right: 0;
  height: 1.5px;
  background: var(--danger);
  z-index: 6;
  pointer-events: none;
}

.ob-now-dot {
  position: absolute;
  left: -4px;
  top: -3px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--danger);
}

/* Crisp Legible Event Card in Time Grid */
.ob-event-card {
  position: absolute;
  border-radius: 6px;
  padding: 4px 7px;
  overflow: hidden;
  cursor: pointer;
  z-index: 4;
  border: 1px solid transparent;
  border-left-width: 3px;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: 1px;
  text-align: left;
  transition: transform var(--transition-fast), box-shadow var(--transition-fast), filter var(--transition-fast);
}

.ob-event-card.compact-short {
  padding: 2px 6px;
  justify-content: center;
}

.ob-event-card.narrow-col {
  padding: 3px 5px;
  border-radius: 5px;
}

.ob-event-card:hover {
  transform: translateY(-1px);
  box-shadow: var(--shadow-sm);
  z-index: 12;
}

.ob-event-card.has-conflict {
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--danger) 48%, transparent);
}

.ob-event-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
  width: 100%;
}

.ob-event-title {
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.25;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  flex: 1;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ob-event-card.tall-card .ob-event-title {
  white-space: normal;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}

.ob-event-card.narrow-col .ob-event-title {
  font-size: 10.5px;
  line-height: 1.2;
  padding-right: 7px;
}

.ob-event-conflict-badge {
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: var(--radius-pill);
  background: var(--danger);
  color: #ffffff;
  flex-shrink: 0;
}

.ob-conflict-dot {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--danger);
  pointer-events: none;
}

.ob-event-time {
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ob-event-card.narrow-col .ob-event-time {
  font-size: 9.5px;
}

.ob-event-loc {
  font-size: 10.5px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Month View */
.ob-month-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.ob-month-dow-row {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-sidebar);
  flex-shrink: 0;
}

.ob-month-dow-cell {
  padding: 7px 10px;
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-muted);
  border-right: 1px solid var(--border-subtle);
}

.ob-month-dow-cell:last-child {
  border-right: none;
}

.ob-month-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  grid-auto-rows: minmax(98px, 1fr);
  overflow-y: auto;
}

.ob-month-cell {
  border-right: 1px solid var(--border-subtle);
  border-bottom: 1px solid var(--border-subtle);
  padding: 6px 7px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  cursor: pointer;
  background: var(--bg-app);
  transition: background var(--transition-fast);
  min-width: 0;
}

.ob-month-cell:hover {
  background: var(--bg-hover);
}

.ob-month-cell.other-month {
  background: var(--bg-sidebar);
  opacity: 0.65;
}

.ob-month-cell.selected {
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 50%, transparent);
}

.ob-month-cell-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.ob-month-day-num {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
}

.ob-month-cell.today .ob-month-day-num {
  background: var(--accent);
  color: var(--accent-on);
  font-weight: 650;
}

.ob-month-pill {
  border: none;
  border-radius: 5px;
  padding: 2px 6px;
  font-size: 11px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border-left: 3px solid transparent;
  color: var(--text-primary);
}

.ob-month-more {
  border: none;
  background: transparent;
  color: var(--accent);
  font-size: 11px;
  font-weight: 550;
  text-align: left;
  cursor: pointer;
  padding: 1px 4px;
}

/* Modals (Event Editor & Conflict Resolver) */
.ob-editor-modal {
  width: 560px;
  max-width: calc(100vw - 32px);
  max-height: 85vh;
}

.ob-form-grid-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.ob-form-grid-3 {
  display: grid;
  grid-template-columns: 1.2fr 1fr 1fr;
  gap: 10px;
}

.ob-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ob-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-secondary);
}

.ob-live-clash {
  padding: 9px 12px;
  border-radius: var(--radius-sm);
  background: var(--warning-soft);
  border: 1px solid color-mix(in srgb, var(--warning) 30%, transparent);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12.5px;
}

.ob-resolver-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-surface-subtle);
  border: 1px solid var(--border-subtle);
  border-left-width: 3px;
}

.ob-modal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 12px 18px 14px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface-subtle);
}

.ob-hidden-file {
  display: none;
}

@media (max-width: 960px) {
  .ob-root {
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr;
  }
  .ob-sidebar {
    border-right: none;
    border-bottom: 1px solid var(--border-subtle);
    max-height: 210px;
  }
  .ob-header-period {
    display: none;
  }
}
"#;
