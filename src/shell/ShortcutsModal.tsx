import { DEFAULT_SHORTCUTS } from '@/core';
import { useWorkspace } from '@/storage';
import { Modal } from '@/components';

const GROUPS = ['Global', 'Navigation', 'Workspace', 'Appearance', 'Extras'] as const;

export function ShortcutsModal() {
  const { shortcutsOpen, setShortcutsOpen } = useWorkspace();

  return (
    <Modal
      open={shortcutsOpen}
      onClose={() => setShortcutsOpen(false)}
      title="Keyboard Shortcuts"
      subtitle="Navigate all 9 Boredroom apps without touching your mouse."
      size="md"
    >
      {GROUPS.map((group) => {
        const items = DEFAULT_SHORTCUTS.filter((s) => s.group === group);
        if (items.length === 0) return null;
        return (
          <div key={group} className="br-shortcut-group">
            <div className="br-section-title" style={{ marginBottom: 6 }}>
              {group}
            </div>
            {items.map((item) => (
              <div key={item.keys} className="br-shortcut-row">
                <span>{item.description}</span>
                <span className="br-kbd">{item.keys}</span>
              </div>
            ))}
          </div>
        );
      })}
    </Modal>
  );
}
