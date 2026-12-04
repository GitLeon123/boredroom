import { useEffect, useState } from 'react';
import { Play, RotateCcw, Terminal, X } from 'lucide-react';
import { APP_REGISTRY, formatBytes, type AppId } from '@/core';
import { STARTER_MACROS, runMacroScript, type MacroRunResult, type StarterMacro } from '@/engines/macros';
import { useWorkspace } from '@/storage';

export function AutomationDrawer() {
  const {
    automationOpen,
    setAutomationOpen,
    route,
    stats,
    settings,
    showToast,
    triggerConfetti,
    dispatchIntent,
  } = useWorkspace();

  const [script, setScript] = useState<string>(() => STARTER_MACROS[0]?.script ?? '');
  const [selectedId, setSelectedId] = useState<string>(() => STARTER_MACROS[0]?.id ?? '');
  const [lastResult, setLastResult] = useState<MacroRunResult | null>(null);

  useEffect(() => {
    if (!automationOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAutomationOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [automationOpen, setAutomationOpen]);

  if (!automationOpen) return null;

  const activeApp: AppId | undefined = route.kind === 'app' ? route.app : undefined;

  const executeScript = (source: string, macroMeta?: StarterMacro) => {
    const targetApp =
      macroMeta && macroMeta.targetApp !== 'any' ? macroMeta.targetApp : activeApp;

    const result = runMacroScript(source, { app: targetApp });
    setLastResult(result);

    if (!result.ok && result.error) {
      showToast(result.error.message, {
        level: 'error',
        quip: result.error.quip,
      });
      return;
    }

    let handledCelebration = false;
    for (const action of result.actions) {
      const t = action.type.toLowerCase();
      if (t === 'trigger_confetti' || t === 'confetti') {
        triggerConfetti();
        handledCelebration = true;
      } else if (t === 'show_toast') {
        const payload = (action.payload ?? action) as Record<string, unknown>;
        showToast(String(payload.title ?? 'Macro complete'), {
          level: (payload.level as 'info' | 'success' | 'warning' | 'error') ?? 'success',
          quip: typeof payload.quip === 'string' ? payload.quip : macroMeta?.toastQuip,
        });
        handledCelebration = true;
      }
    }

    if (targetApp) {
      dispatchIntent({ type: 'run-macro', macroId: macroMeta?.id, script: source, targetApp }, false);
    }

    if (!handledCelebration) {
      showToast(
        macroMeta ? `Ran "${macroMeta.name}"` : `Macro finished (${result.stepsExecuted} steps)`,
        {
          level: 'success',
          quip: macroMeta?.toastQuip ?? 'Automation completed without waking up IT.',
        },
      );
    }
  };

  return (
    <div
      className="br-drawer-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setAutomationOpen(false);
      }}
    >
      <aside className="br-drawer" aria-label="Automation Studio">
        <div className="br-drawer-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Terminal size={16} style={{ color: 'var(--accent)' }} />
            <strong>Automation Studio</strong>
          </div>
          <button
            type="button"
            className="br-icon-btn"
            onClick={() => setAutomationOpen(false)}
            aria-label="Close Automation Studio"
          >
            <X size={16} />
          </button>
        </div>

        <div className="br-drawer-body">
          <div className="br-storage-box" style={{ marginBottom: 16 }}>
            <div className="br-storage-stats">
              <span>
                Context:{' '}
                <strong>{activeApp ? APP_REGISTRY[activeApp].name : 'Launchpad'}</strong>
              </span>
              <span className="br-pill br-tabular">
                {stats.fileCount} files · {formatBytes(stats.totalBytes)}
              </span>
            </div>
          </div>

          <div className="br-section-title" style={{ marginBottom: 8 }}>
            Starter Macros
          </div>
          <div style={{ marginBottom: 16 }}>
            {STARTER_MACROS.map((macro) => (
              <div key={macro.id} className="br-macro-card">
                <div className="br-macro-card-top">
                  <span className="br-macro-card-name">{macro.name}</span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="br-btn br-btn-ghost br-btn-xs"
                      data-active={selectedId === macro.id}
                      onClick={() => {
                        setSelectedId(macro.id);
                        setScript(macro.script);
                      }}
                    >
                      Load
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-primary br-btn-xs"
                      onClick={() => {
                        setSelectedId(macro.id);
                        setScript(macro.script);
                        executeScript(macro.script, macro);
                      }}
                    >
                      <Play size={11} /> Run
                    </button>
                  </div>
                </div>
                <div className="br-macro-card-desc">
                  {settings.humor === 'full' ? macro.humorNote : macro.description}
                </div>
              </div>
            ))}
          </div>

          <div className="br-section-title" style={{ marginBottom: 6 }}>
            Sandboxed Macro Script
          </div>
          <textarea
            className="br-macro-editor"
            value={script}
            spellCheck={false}
            onChange={(e) => setScript(e.target.value)}
            aria-label="Macro script editor"
          />

          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button
              type="button"
              className="br-btn br-btn-primary br-btn-sm"
              onClick={() => executeScript(script)}
            >
              <Play size={13} /> Run Script
            </button>
            <button
              type="button"
              className="br-btn br-btn-subtle br-btn-sm"
              onClick={() => {
                const match = STARTER_MACROS.find((m) => m.id === selectedId) ?? STARTER_MACROS[0];
                if (match) setScript(match.script);
                setLastResult(null);
              }}
            >
              <RotateCcw size={13} /> Reset
            </button>
          </div>

          {lastResult && (
            <div className="br-macro-trace" aria-live="polite">
              <div style={{ fontWeight: 600, color: lastResult.ok ? 'var(--success)' : 'var(--danger)' }}>
                {lastResult.ok
                  ? `✓ Completed (${lastResult.stepsExecuted} steps, ${lastResult.actions.length} actions)`
                  : `✕ ${lastResult.error?.message ?? 'Execution failed'}`}
              </div>
              {lastResult.trace.map((line, i) => (
                <div key={i} style={{ color: 'var(--text-secondary)' }}>
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
