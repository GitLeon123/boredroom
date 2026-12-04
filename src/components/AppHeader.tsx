import React from 'react';
import {
  ExternalLink,
  Home,
  Keyboard,
  LayoutGrid,
  Moon,
  MoreHorizontal,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  StickyNote,
  Sun,
  Terminal,
} from 'lucide-react';
import { APP_REGISTRY, formatHashRoute, openHashInNewTab, type AppId } from '@/core';
import { useWorkspace } from '@/storage';
import { AppIcon } from './AppIcon';
import { Popover } from './Popover';

export interface AppHeaderProps {
  app: AppId;
  title?: string;
  onTitleChange?: (nextTitle: string) => void;
  titlePlaceholder?: string;
  status?: string;
  center?: React.ReactNode;
  actions?: React.ReactNode;
  extraMenuItems?: React.ReactNode;
}

export function AppHeader({
  app,
  title,
  onTitleChange,
  titlePlaceholder,
  status,
  center,
  actions,
  extraMenuItems,
}: AppHeaderProps) {
  const {
    route,
    settings,
    updateSettings,
    goHome,
    launcherOpen,
    setLauncherOpen,
    setPaletteOpen,
    setSettingsOpen,
    setShortcutsOpen,
    setQuickCaptureOpen,
    setAutomationOpen,
    togglePanicMode,
    loadSampleForApp,
  } = useWorkspace();

  const meta = APP_REGISTRY[app];
  const currentHash = formatHashRoute(route);

  return (
    <header className="br-app-header" data-app={app}>
      <div className="br-header-left">
        <button
          type="button"
          className="br-icon-btn"
          data-active={launcherOpen}
          aria-label="Open app switcher"
          title="App Switcher"
          onClick={(e) => {
            e.stopPropagation();
            setLauncherOpen((o) => !o);
          }}
        >
          <LayoutGrid size={16} strokeWidth={1.9} />
        </button>

        <button
          type="button"
          className="br-header-app-btn"
          onClick={goHome}
          title={`${meta.name} — Return to Boredroom Home (Alt+0)`}
        >
          <AppIcon app={app} size="xs" />
          <span>{meta.name}</span>
        </button>

        {title !== undefined && (
          <>
            <span className="br-header-slash" aria-hidden="true">
              /
            </span>
            {onTitleChange ? (
              <input
                type="text"
                className="br-doc-title-input"
                value={title}
                placeholder={titlePlaceholder ?? meta.blankTitle}
                aria-label="Document title"
                onChange={(e) => onTitleChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    (e.target as HTMLInputElement).blur();
                  }
                }}
              />
            ) : (
              <span className="br-doc-title-static">{title || meta.blankTitle}</span>
            )}
          </>
        )}

        {status && <span className="br-header-status">{status}</span>}
      </div>

      <div className="br-header-center">{center}</div>

      <div className="br-header-right">
        {actions}

        <button
          type="button"
          className="br-icon-btn"
          onClick={() => setPaletteOpen(true)}
          title="Command Palette (Ctrl/Cmd+K)"
          aria-label="Command Palette"
        >
          <Search size={15} />
        </button>

        <button
          type="button"
          className="br-icon-btn"
          onClick={() =>
            updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
          }
          title={`Switch to ${settings.theme === 'dark' ? 'Light' : 'Dark'} mode (Ctrl/Cmd+Shift+L)`}
          aria-label="Toggle theme"
        >
          {settings.theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        <Popover
          align="right"
          width={236}
          trigger={
            <button
              type="button"
              className="br-icon-btn"
              title="More options"
              aria-label="More options"
            >
              <MoreHorizontal size={16} />
            </button>
          }
        >
          {(close) => (
            <>
              <button
                type="button"
                className="br-menu-item"
                onClick={() => {
                  close();
                  goHome();
                }}
              >
                <span className="br-menu-item-left">
                  <Home size={14} /> Boredroom Home
                </span>
                <span className="br-kbd">Alt+0</span>
              </button>

              <button
                type="button"
                className="br-menu-item"
                onClick={() => {
                  close();
                  openHashInNewTab(currentHash);
                }}
              >
                <span className="br-menu-item-left">
                  <ExternalLink size={14} /> Open in New Tab
                </span>
              </button>

              <button
                type="button"
                className="br-menu-item"
                onClick={() => {
                  close();
                  void loadSampleForApp(app);
                }}
              >
                <span className="br-menu-item-left">
                  <Sparkles size={14} /> Load {meta.name} Sample
                </span>
              </button>

              {extraMenuItems && (
                <>
                  <div className="br-menu-sep" />
                  <div onClick={close}>{extraMenuItems}</div>
                </>
              )}

              <div className="br-menu-sep" />

              <button
                type="button"
                className="br-menu-item"
                onClick={() => {
                  close();
                  setQuickCaptureOpen(true);
                }}
              >
                <span className="br-menu-item-left">
                  <StickyNote size={14} /> Quick Capture Note
                </span>
                <span className="br-kbd">Alt+N</span>
              </button>

              <button
                type="button"
                className="br-menu-item"
                onClick={() => {
                  close();
                  setAutomationOpen(true);
                }}
              >
                <span className="br-menu-item-left">
                  <Terminal size={14} /> Automation Studio
                </span>
                <span className="br-kbd">⌘⇧M</span>
              </button>

              <button
                type="button"
                className="br-menu-item"
                onClick={() => {
                  close();
                  setShortcutsOpen(true);
                }}
              >
                <span className="br-menu-item-left">
                  <Keyboard size={14} /> Keyboard Shortcuts
                </span>
                <span className="br-kbd">?</span>
              </button>

              <button
                type="button"
                className="br-menu-item"
                onClick={() => {
                  close();
                  setSettingsOpen(true);
                }}
              >
                <span className="br-menu-item-left">
                  <Settings size={14} /> Settings
                </span>
                <span className="br-kbd">⌘,</span>
              </button>

              <div className="br-menu-sep" />

              <button
                type="button"
                className="br-menu-item"
                onClick={() => {
                  close();
                  togglePanicMode(true);
                }}
              >
                <span className="br-menu-item-left">
                  <ShieldAlert size={14} /> Panic Mode (Ledger)
                </span>
                <span className="br-kbd">⌘⇧B</span>
              </button>
            </>
          )}
        </Popover>
      </div>
    </header>
  );
}
