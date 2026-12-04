use boredroom_core::now_iso;
use boredroom_storage::WorkspaceContext;
use leptos::prelude::*;

use crate::model::{RichNapkinNote, RichNapkinWorkspace};

#[derive(Clone, Copy)]
pub(crate) struct NapkinStore {
    pub ctx: WorkspaceContext,
    pub file_id: RwSignal<String>,
    pub workspace: RwSignal<RichNapkinWorkspace>,
    pub selected_note_id: RwSignal<Option<String>>,
}

impl NapkinStore {
    pub fn persist(self) {
        let Some(fid) = self.file_id.try_get_untracked() else {
            return;
        };
        if fid.is_empty() {
            return;
        }
        let json = self.workspace.with_untracked(|ws| {
            ws.mirror_sketches();
            ws.to_json_pretty()
        });
        self.ctx.update_drive(|d| {
            let _ = d.save_content(&fid, json, None);
        });
    }

    pub fn mutate_workspace(self, f: impl FnOnce(&mut RichNapkinWorkspace)) {
        self.workspace.update(f);
        self.persist();
    }

    pub fn mutate_selected_note(self, f: impl FnOnce(&mut RichNapkinNote)) {
        let Some(nid) = self.selected_note_id.get_untracked() else {
            return;
        };
        self.mutate_workspace(|ws| {
            if let Some(note) = ws.notes.iter_mut().find(|n| n.id == nid) {
                f(note);
                note.updated_at = now_iso();
            }
        });
    }
}
