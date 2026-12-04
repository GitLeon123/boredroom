import { useEffect, useMemo, useRef, useState } from 'react';
import { Command, Search, Sparkles, Terminal } from 'lucide-react';
import {
  APP_REGISTRY,
  COMMAND_CATEGORY_LABELS,
  COMMAND_CATEGORY_ORDER,
  cleanDisplayName,
  filterCommands,
  getBaseCommands,
  type CommandCategory,
  type CommandItem,
} from '@/core';
import { STARTER_MACROS, runMacroScript } from '@/engines/macros';
import { useWorkspace } from '@/storage';
import { AppIcon } from '@/components';

export function CommandPaletteModal() {
  const {
    paletteOpen,
    setPaletteOpen,
    files,
    settings,
    updateSettings,
    goHome,
    openApp,
    createBlankFile,
    setAutomationOpen,
    setSettingsOpen,
    setShortcutsOpen,
    setQuickCaptureOpen,
    setDesktopModalOpen,
    exportBackup,
    loadDemo,
    clearWorkspace,
    togglePanicMode,
    triggerConfetti,
    showToast,
    dispatchIntent,
  } = useWorkspace();

  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const allCommands = useMemo<CommandItem[]>(() => {
    const fileCommands: CommandItem[] = files
      .filter((f) => !f.trashed && !f.hidden)
      .slice(0, 100)
      .map((f) => ({
        id: `file-${f.id}`,
        title: cleanDisplayName(f.name),
        subtitle: `${APP_REGISTRY[f.app].name} · ${f.folderPath}`,
        category: 'files',
        keywords: [f.name.toLowerCase(), f.folderPath.toLowerCase(), APP_REGISTRY[f.app].name.toLowerCase(), ...f.tags],
        appId: f.app,
        action: { type: 'open-file', fileId: f.id, app: f.app },
      }));

    const macroCommands: CommandItem[] = STARTER_MACROS.map((m) => ({
      id: `macro-${m.id}`,
      title: `Run Macro: ${m.name}`,
      subtitle: settings.humor === 'full' ? m.humorNote : m.description,
      category: 'macros',
      keywords: ['macro', 'automation', m.name.toLowerCase(), m.targetApp],
      appId: m.targetApp === 'any' ? undefined : m.targetApp,
      action: { type: 'run-macro', macroId: m.id },
    }));

    return [...fileCommands, ...getBaseCommands(), ...macroCommands];
  }, [files, settings.humor]);

  const filtered = useMemo(() => filterCommands(allCommands, query, 28), [allCommands, query]);

  const grouped = useMemo(() => {
    const map = new Map<CommandCategory, CommandItem[]>();
    for (const item of filtered) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return COMMAND_CATEGORY_ORDER.filter((cat) => (map.get(cat)?.length ?? 0) > 0).map((cat) => ({
      category: cat,
      label: COMMAND_CATEGORY_LABELS[cat],
      items: map.get(cat)!,
    }));
  }, [filtered]);

  const flatItems = useMemo(() => grouped.flatMap((g) => g.items), [grouped]);

  useEffect(() => {
    if (paletteOpen) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [paletteOpen]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!paletteOpen) return;
    const activeEl = listRef.current?.querySelector(`[data-cmd-index="${activeIdx}"]`);
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIdx, paletteOpen]);

  if (!paletteOpen) return null;

  const execute = (item: CommandItem) => {
    setPaletteOpen(false);
    const act = item.action;
    switch (act.type) {
      case 'go-home':
        goHome();
        break;
      case 'switch-app':
        openApp(act.app);
        break;
      case 'create-blank':
        void createBlankFile(act.app);
        break;
      case 'open-file':
        openApp(act.app, act.fileId);
        break;
      case 'run-macro': {
        const macro = STARTER_MACROS.find((m) => m.id === act.macroId);
        if (!macro) break;
        const target = macro.targetApp === 'any' ? undefined : macro.targetApp;
        const res = runMacroScript(macro.script, { app: target });
        if (res.actions.some((a) => a.type === 'trigger_confetti' || a.type === 'confetti')) {
          triggerConfetti();
        }
        if (target) {
          dispatchIntent({ type: 'run-macro', macroId: macro.id, script: macro.script, targetApp: target }, false);
        }
        showToast(`Ran macro "${macro.name}"`, {
          level: res.ok ? 'success' : 'error',
          quip: res.ok ? macro.toastQuip : res.error?.quip,
        });
        break;
      }
      case 'toggle-theme':
        updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
        break;
      case 'toggle-density':
        updateSettings({ density: settings.density === 'calm' ? 'compact' : 'calm' });
        break;
      case 'toggle-humor': {
        const next = settings.humor === 'full' ? 'zen' : 'full';
        updateSettings({ humor: next });
        showToast(next === 'full' ? 'Full Boredroom wit enabled' : 'Corporate Zen mode enabled', {
          quip: next === 'full' ? 'Snark calibrated to Q4 executive standards.' : undefined,
        });
        break;
      }
      case 'set-accent':
        updateSettings({ accent: act.accent });
        break;
      case 'open-automation':
        setAutomationOpen(true);
        break;
      case 'open-settings':
        setSettingsOpen(true);
        break;
      case 'open-shortcuts':
        setShortcutsOpen(true);
        break;
      case 'open-quick-capture':
        setQuickCaptureOpen(true);
        break;
      case 'open-desktop-modal':
        setDesktopModalOpen(true);
        break;
      case 'export-backup':
        void exportBackup();
        break;
      case 'load-demo':
        void loadDemo();
        break;
      case 'clear-blank':
        void clearWorkspace();
        break;
      case 'toggle-panic':
        togglePanicMode();
        break;
      case 'trigger-confetti':
        triggerConfetti();
        showToast('Celebration initiated', {
          level: 'success',
          quip: 'Finance approved this confetti expenditure retroactively.',
        });
        break;
    }
  };

  let runningIdx = 0;

  return (
    <div
      className="br-palette-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setPaletteOpen(false);
      }}
    >
      <div
        className="br-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            setPaletteOpen(false);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIdx((i) => (flatItems.length ? (i + 1) % flatItems.length : 0));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIdx((i) =>
              flatItems.length ? (i - 1 + flatItems.length) % flatItems.length : 0,
            );
          } else if (e.key === 'Enter' && flatItems[activeIdx]) {
            e.preventDefault();
            execute(flatItems[activeIdx]);
          }
        }}
      >
        <div className="br-palette-input-row">
          <Search size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            className="br-palette-input"
            placeholder="Search apps, files, macros, or actions…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search commands"
          />
          <span className="br-kbd">Esc</span>
        </div>

        <div ref={listRef} className="br-palette-list" role="listbox">
          {grouped.length === 0 ? (
            <div className="br-recent-empty">No matching apps, files, or commands.</div>
          ) : (
            grouped.map((group) => (
              <div key={group.category}>
                <div className="br-palette-group">{group.label}</div>
                {group.items.map((item) => {
                  const idx = runningIdx++;
                  const selected = idx === activeIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-cmd-index={idx}
                      data-selected={selected}
                      className="br-palette-item"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => execute(item)}
                    >
                      <div className="br-palette-item-left">
                        {item.appId ? (
                          <AppIcon app={item.appId} size="xs" />
                        ) : item.category === 'macros' ? (
                          <Terminal size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                        ) : item.category === 'delight' ? (
                          <Sparkles size={15} style={{ color: 'var(--warning)', flexShrink: 0 }} />
                        ) : (
                          <Command size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div className="br-palette-item-title">{item.title}</div>
                          <div className="br-palette-item-sub">{item.subtitle}</div>
                        </div>
                      </div>
                      {item.shortcut && <span className="br-kbd">{item.shortcut}</span>}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="br-palette-foot">
          <span>↑↓ Navigate · ↵ Run · Esc Close</span>
          <span className="br-tabular">{flatItems.length} results</span>
        </div>
      </div>
    </div>
  );
}
