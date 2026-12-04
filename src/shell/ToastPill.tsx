import { useWorkspace } from '@/storage';

export function ToastPill() {
  const { toast, dismissToast } = useWorkspace();
  if (!toast) return null;

  return (
    <div
      className="br-toast-pill"
      role="status"
      aria-live="polite"
      onClick={dismissToast}
      title="Click to dismiss"
    >
      <span className="br-toast-dot" data-level={toast.level} aria-hidden="true" />
      <div className="br-toast-copy">
        <span className="br-toast-title">{toast.title}</span>
        {toast.quip && <span className="br-toast-quip">{toast.quip}</span>}
      </div>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          className="br-toast-action"
          onClick={(e) => {
            e.stopPropagation();
            const fn = toast.onAction;
            dismissToast();
            fn?.();
          }}
        >
          {toast.actionLabel}
        </button>
      )}
    </div>
  );
}
