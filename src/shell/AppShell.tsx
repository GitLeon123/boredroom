import React, { Suspense, lazy, useEffect, useMemo, useRef } from 'react';
import {
  APP_ORDER,
  LOADING_QUIPS,
  getRandomQuip,
  isEditableElement,
  type AppId,
} from '@/core';
import { useWorkspace } from '@/storage';
import { LaunchpadHome } from './LaunchpadHome';
import { AppLauncherPopover } from './AppLauncherPopover';
import { CommandPaletteModal } from './CommandPaletteModal';
import { SettingsModal } from './SettingsModal';
import { ShortcutsModal } from './ShortcutsModal';
import { QuickCaptureModal } from './QuickCaptureModal';
import { AutomationDrawer } from './AutomationDrawer';
import { DesktopInstallModal } from './DesktopInstallModal';
import { ToastPill } from './ToastPill';
import { PanicOverlay } from './PanicOverlay';
import { ConfettiOverlay } from './ConfettiOverlay';

const LazyApps: Record<AppId, React.LazyExoticComponent<React.ComponentType>> = {
  typo: lazy(() => import('@/apps/typo')),
  cellmate: lazy(() => import('@/apps/cellmate')),
  slideways: lazy(() => import('@/apps/slideways')),
  replyall: lazy(() => import('@/apps/replyall')),
  overbook: lazy(() => import('@/apps/overbook')),
  napkin: lazy(() => import('@/apps/napkin')),
  redtape: lazy(() => import('@/apps/redtape')),
  hoard: lazy(() => import('@/apps/hoard')),
  squint: lazy(() => import('@/apps/squint')),
};

const KONAMI_SEQUENCE = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
];

function AppLoadingFallback() {
  const { settings } = useWorkspace();
  const quip = useMemo(
    () => (settings.humor === 'full' ? getRandomQuip(LOADING_QUIPS) : 'Loading app…'),
    [settings.humor],
  );
  return (
    <div className="br-loading-screen">
      <div className="br-spinner" />
      <span style={{ fontSize: 13 }}>{quip}</span>
    </div>
  );
}

export function AppShell() {
  const {
    ready,
    route,
    settings,
    updateSettings,
    goHome,
    openApp,
    panicMode,
    togglePanicMode,
    triggerConfetti,
    showToast,
    launcherOpen,
    setLauncherOpen,
    paletteOpen,
    setPaletteOpen,
    settingsOpen,
    setSettingsOpen,
    shortcutsOpen,
    setShortcutsOpen,
    quickCaptureOpen,
    setQuickCaptureOpen,
    automationOpen,
    setAutomationOpen,
    desktopModalOpen,
    setDesktopModalOpen,
  } = useWorkspace();

  const konamiPosRef = useRef(0);

  // Global keyboard shortcuts & Konami Easter egg
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key;
      const lower = key.toLowerCase();
      const editable = isEditableElement(e.target);

      // Ctrl/Cmd + K -> Command Palette
      if (mod && !e.shiftKey && !e.altKey && lower === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      // Ctrl/Cmd + Shift + L -> Toggle Theme
      if (mod && e.shiftKey && lower === 'l') {
        e.preventDefault();
        updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
        return;
      }

      // Ctrl/Cmd + , -> Settings
      if (mod && !e.shiftKey && key === ',') {
        e.preventDefault();
        setSettingsOpen((v) => !v);
        return;
      }

      // Ctrl/Cmd + Shift + M -> Automation Studio
      if (mod && e.shiftKey && lower === 'm') {
        e.preventDefault();
        setAutomationOpen((v) => !v);
        return;
      }

      // Ctrl/Cmd + Shift + B -> Panic Mode (ERP Ledger)
      if (mod && e.shiftKey && lower === 'b') {
        e.preventDefault();
        togglePanicMode();
        return;
      }

      // Alt + 0 -> Home, Alt + 1..9 -> Apps
      if (e.altKey && !mod && !e.shiftKey) {
        if (key === '0') {
          e.preventDefault();
          goHome();
          return;
        }
        const digit = Number.parseInt(key, 10);
        if (digit >= 1 && digit <= 9) {
          e.preventDefault();
          openApp(APP_ORDER[digit - 1]);
          return;
        }
        if (lower === 'n') {
          e.preventDefault();
          setQuickCaptureOpen(true);
          return;
        }
      }

      // ? -> Keyboard Shortcuts (only when not typing)
      if (!editable && !mod && !e.altKey && key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      // Esc -> Dismiss overlays in priority order
      if (key === 'Escape') {
        if (launcherOpen) {
          setLauncherOpen(false);
          return;
        }
        if (panicMode) {
          togglePanicMode(false);
          return;
        }
        if (paletteOpen) {
          setPaletteOpen(false);
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (desktopModalOpen) {
          setDesktopModalOpen(false);
          return;
        }
        if (quickCaptureOpen) {
          setQuickCaptureOpen(false);
          return;
        }
        if (automationOpen) {
          setAutomationOpen(false);
          return;
        }
      }

      // Konami Code (when not typing)
      if (!editable && !mod && !e.altKey) {
        const expected = KONAMI_SEQUENCE[konamiPosRef.current];
        if (key === expected || lower === expected) {
          konamiPosRef.current += 1;
          if (konamiPosRef.current === KONAMI_SEQUENCE.length) {
            konamiPosRef.current = 0;
            triggerConfetti();
            showToast('Konami code unlocked', {
              level: 'success',
              quip: 'Mandatory Fun Committee status upgraded to Executive Platinum.',
            });
          }
        } else {
          konamiPosRef.current = key === KONAMI_SEQUENCE[0] ? 1 : 0;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    automationOpen,
    desktopModalOpen,
    goHome,
    launcherOpen,
    openApp,
    paletteOpen,
    panicMode,
    quickCaptureOpen,
    setAutomationOpen,
    setDesktopModalOpen,
    setLauncherOpen,
    setPaletteOpen,
    setQuickCaptureOpen,
    setSettingsOpen,
    setShortcutsOpen,
    settings.theme,
    shortcutsOpen,
    showToast,
    togglePanicMode,
    triggerConfetti,
    updateSettings,
    settingsOpen,
  ]);

  const ActiveAppComponent = route.kind === 'app' ? LazyApps[route.app] : null;

  return (
    <div className="br-shell">
      {!ready ? (
        <AppLoadingFallback />
      ) : route.kind === 'home' ? (
        <LaunchpadHome />
      ) : (
        <div className="br-independent-app">
          <Suspense fallback={<AppLoadingFallback />}>
            {ActiveAppComponent ? <ActiveAppComponent /> : null}
          </Suspense>
        </div>
      )}

      <AppLauncherPopover />
      <CommandPaletteModal />
      <SettingsModal />
      <ShortcutsModal />
      <QuickCaptureModal />
      <AutomationDrawer />
      <DesktopInstallModal />
      <ToastPill />
      <PanicOverlay />
      <ConfettiOverlay />
    </div>
  );
}
