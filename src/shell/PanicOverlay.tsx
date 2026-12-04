import { PANIC_REPORT_HEADER, PANIC_REPORT_LINES, PANIC_REPORT_STATUS } from '@/core';
import { useWorkspace } from '@/storage';

export function PanicOverlay() {
  const { panicMode, togglePanicMode } = useWorkspace();
  if (!panicMode) return null;

  return (
    <div
      className="br-panic-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Consolidated ERP Financial Ledger"
      onDoubleClick={() => togglePanicMode(false)}
    >
      <div className="br-panic-topbar">
        <span>{PANIC_REPORT_HEADER}</span>
        <span>{PANIC_REPORT_STATUS}</span>
      </div>
      <pre className="br-panic-body">{PANIC_REPORT_LINES.join('\n')}</pre>
    </div>
  );
}
