import { useEffect, useRef } from 'react';
import { Download, ExternalLink, Home, Plus, Search } from 'lucide-react';
import { APP_LIST, openHashInNewTab } from '@/core';
import { useWorkspace } from '@/storage';
import { AppIcon, BrandMark } from '@/components';

export function AppLauncherPopover() {
  const {
    launcherOpen,
    setLauncherOpen,
    route,
    goHome,
    openApp,
    createBlankFile,
    setPaletteOpen,
    setDesktopModalOpen,
  } = useWorkspace();

  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!launcherOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setLauncherOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [launcherOpen, setLauncherOpen]);

  if (!launcherOpen) return null;

  const activeApp = route.kind === 'app' ? route.app : null;

  return (
    <div ref={ref} className="br-launcher-popover" role="menu" aria-label="Boredroom App Switcher">
      <div className="br-launcher-head">
        <button
          type="button"
          className="br-btn br-btn-ghost br-btn-sm"
          onClick={() => {
            setLauncherOpen(false);
            goHome();
          }}
        >
          <BrandMark size={18} />
          <span style={{ fontWeight: 600 }}>Boredroom Home</span>
        </button>
        <span className="br-kbd">Alt+0</span>
      </div>

      <div className="br-launcher-grid">
        {APP_LIST.map((app) => (
          <div
            key={app.id}
            className="br-launcher-tile"
            data-active={activeApp === app.id}
            role="menuitem"
            tabIndex={0}
            onClick={() => {
              setLauncherOpen(false);
              openApp(app.id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setLauncherOpen(false);
                openApp(app.id);
              }
            }}
          >
            <AppIcon app={app.id} size="md" />
            <span className="br-launcher-tile-name">{app.name}</span>
            <button
              type="button"
              className="br-new-tab-btn"
              title={`Open ${app.name} in new tab`}
              aria-label={`Open ${app.name} in new tab`}
              onClick={(e) => {
                e.stopPropagation();
                openHashInNewTab(`#/${app.id}`);
              }}
            >
              <ExternalLink size={12} />
            </button>
          </div>
        ))}
      </div>

      <div className="br-launcher-foot">
        <button
          type="button"
          className="br-btn br-btn-ghost br-btn-xs"
          onClick={() => {
            setLauncherOpen(false);
            const target =
              activeApp &&
              (activeApp === 'typo' ||
                activeApp === 'cellmate' ||
                activeApp === 'slideways' ||
                activeApp === 'napkin' ||
                activeApp === 'redtape')
                ? activeApp
                : 'typo';
            void createBlankFile(target);
          }}
        >
          <Plus size={13} /> New blank
        </button>

        <button
          type="button"
          className="br-btn br-btn-ghost br-btn-xs"
          onClick={() => {
            setLauncherOpen(false);
            setDesktopModalOpen(true);
          }}
        >
          <Download size={13} /> Offline App
        </button>

        <button
          type="button"
          className="br-btn br-btn-ghost br-btn-xs"
          onClick={() => {
            setLauncherOpen(false);
            setPaletteOpen(true);
          }}
        >
          <Search size={13} /> Search
        </button>

        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          title="Home"
          aria-label="Home"
          onClick={() => {
            setLauncherOpen(false);
            goHome();
          }}
        >
          <Home size={13} />
        </button>
      </div>
    </div>
  );
}
