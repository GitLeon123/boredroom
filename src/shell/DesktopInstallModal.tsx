import { Check, Copy, Download, Laptop, Terminal } from 'lucide-react';
import { useState } from 'react';
import { copyToClipboard, detectUserOs } from '@/core';
import { useWorkspace } from '@/storage';
import { Modal } from '@/components';

const WIN_URL =
  'https://github.com/GitLeon123/boredroom/releases/latest/download/boredroom-windows-x64.zip';
const LINUX_URL =
  'https://github.com/GitLeon123/boredroom/releases/latest/download/boredroom-linux-x64.tar.gz';

export function DesktopInstallModal() {
  const { desktopModalOpen, setDesktopModalOpen, installPrompt, isStandalonePwa, promptPwaInstall, showToast } =
    useWorkspace();
  const [copiedCli, setCopiedCli] = useState(false);
  const os = detectUserOs();

  const cliCommand = 'npm run build && npm run desktop';

  const handleCopyCli = async () => {
    await copyToClipboard(cliCommand);
    setCopiedCli(true);
    showToast('Copied desktop launcher command');
    setTimeout(() => setCopiedCli(false), 1800);
  };

  return (
    <Modal
      open={desktopModalOpen}
      onClose={() => setDesktopModalOpen(false)}
      title="Install Offline & Desktop App"
      subtitle="Zero cloud accounts, 100% local IndexedDB storage across macOS, Windows, and Linux."
      size="md"
    >
      <div className="br-settings-section">
        <div className="br-settings-row">
          <div>
            <div className="br-settings-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Laptop size={15} style={{ color: 'var(--accent)' }} />
              Installable Offline PWA (Recommended)
            </div>
            <div className="br-settings-hint">
              {isStandalonePwa
                ? 'Boredroom is already running as an installed standalone offline app.'
                : 'Runs offline in a dedicated window with instant launch and OS dock/taskbar icon.'}
            </div>
          </div>
          {isStandalonePwa ? (
            <span className="br-pill br-pill-accent">
              <Check size={12} /> Installed
            </span>
          ) : installPrompt ? (
            <button
              type="button"
              className="br-btn br-btn-primary"
              onClick={() => void promptPwaInstall()}
            >
              <Download size={14} /> Install Now
            </button>
          ) : (
            <span className="br-pill">Browser Install Menu</span>
          )}
        </div>
        {!isStandalonePwa && !installPrompt && (
          <div className="br-settings-hint">
            Tip: Click the <strong>Install Boredroom</strong> icon in your browser address bar (Chrome, Edge, Brave, or Safari → Add to Dock).
          </div>
        )}
      </div>

      <div className="br-settings-section">
        <div className="br-settings-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Terminal size={15} style={{ color: 'var(--accent)' }} />
          Local Node.js Desktop Launcher
        </div>
        <div className="br-settings-hint">
          Starts a pure-Node local server on <code>http://127.0.0.1:17365</code> (preserving your IndexedDB origin) and opens a clean chromeless window.
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <code
            className="br-input br-mono"
            style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-canvas)' }}
          >
            {cliCommand}
          </code>
          <button type="button" className="br-btn br-btn-subtle" onClick={() => void handleCopyCli()}>
            {copiedCli ? <Check size={14} /> : <Copy size={14} />}
            {copiedCli ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      <div className="br-settings-section">
        <div className="br-settings-label">Standalone Prebuilt Executables</div>
        <div className="br-settings-hint">
          Self-contained Node Single Executable Applications packaged cleanly in GitHub Releases.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <a
            href={WIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`br-btn ${os === 'windows' ? 'br-btn-primary' : 'br-btn-subtle'}`}
            style={{ textDecoration: 'none' }}
          >
            <Download size={14} /> Windows (x64 .zip)
          </a>
          <a
            href={LINUX_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={`br-btn ${os === 'linux' ? 'br-btn-primary' : 'br-btn-subtle'}`}
            style={{ textDecoration: 'none' }}
          >
            <Download size={14} /> Linux (x64 .tar.gz)
          </a>
        </div>
      </div>
    </Modal>
  );
}
