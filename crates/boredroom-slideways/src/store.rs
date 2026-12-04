use boredroom_storage::WorkspaceContext;
use leptos::prelude::*;

use crate::model::{DeckHistory, RichElement, RichSlideDeck};

#[derive(Clone, Copy)]
pub(crate) struct SlidewaysStore {
    pub ctx: WorkspaceContext,
    pub file_id: RwSignal<String>,
    pub deck: RwSignal<RichSlideDeck>,
    pub history: RwSignal<DeckHistory>,
    pub typing_snapshot_taken: RwSignal<bool>,
    pub current_slide_idx: RwSignal<usize>,
    pub selected_el_id: RwSignal<Option<String>>,
    pub editing_el_id: RwSignal<Option<String>>,
}

impl SlidewaysStore {
    pub fn persist(self) {
        let Some(fid) = self.file_id.try_get_untracked() else {
            return;
        };
        if fid.is_empty() {
            return;
        }
        let json = self.deck.with_untracked(|d| d.to_json_pretty());
        let title_clean = self.deck.with_untracked(|d| d.title.trim().to_string());
        self.ctx.update_drive(|drive| {
            let _ = drive.save_content(&fid, json, None);
            if !title_clean.is_empty() {
                if let Some(f) = drive.get_file_mut(&fid) {
                    if f.name != title_clean {
                        f.name = title_clean;
                    }
                }
            }
        });
    }

    pub fn push_undo_snapshot(self, snapshot: RichSlideDeck) {
        self.history.update(|h| h.push(snapshot));
    }

    /// Discrete undoable mutation on the deck.
    pub fn mutate_deck(self, f: impl FnOnce(&mut RichSlideDeck)) {
        let before = self.deck.get_untracked();
        self.push_undo_snapshot(before);
        self.typing_snapshot_taken.set(false);
        self.deck.update(|d| {
            f(d);
            let idx = self.current_slide_idx.get_untracked();
            if let Some(sl) = d.slides.get_mut(idx) {
                sl.sync_summary_from_elements();
            }
        });
        self.persist();
    }

    /// Continuous typing mutation — captures one undo snapshot at the start of a typing session.
    pub fn mutate_deck_typing(self, f: impl FnOnce(&mut RichSlideDeck)) {
        if !self.typing_snapshot_taken.get_untracked() {
            let before = self.deck.get_untracked();
            self.push_undo_snapshot(before);
            self.typing_snapshot_taken.set(true);
        }
        self.deck.update(|d| {
            f(d);
            let idx = self.current_slide_idx.get_untracked();
            if let Some(sl) = d.slides.get_mut(idx) {
                sl.sync_summary_from_elements();
            }
        });
        self.persist();
    }

    pub fn mutate_selected_el(self, f: impl FnOnce(&mut RichElement)) {
        let Some(sel_id) = self.selected_el_id.get_untracked() else {
            return;
        };
        let idx = self.current_slide_idx.get_untracked();
        self.mutate_deck(|d| {
            if let Some(sl) = d.slides.get_mut(idx) {
                if let Some(el) = sl.elements.iter_mut().find(|e| e.id == sel_id) {
                    f(el);
                }
            }
        });
    }

    pub fn mutate_selected_el_typing(self, f: impl FnOnce(&mut RichElement)) {
        let Some(sel_id) = self.selected_el_id.get_untracked() else {
            return;
        };
        let idx = self.current_slide_idx.get_untracked();
        self.mutate_deck_typing(|d| {
            if let Some(sl) = d.slides.get_mut(idx) {
                if let Some(el) = sl.elements.iter_mut().find(|e| e.id == sel_id) {
                    f(el);
                }
            }
        });
    }

    pub fn undo(self) {
        let cur = self.deck.get_untracked();
        let mut restored = None;
        self.history.update(|h| {
            restored = h.undo(cur);
        });
        if let Some(prev) = restored {
            let max_idx = prev.slides.len().saturating_sub(1);
            self.deck.set(prev);
            self.current_slide_idx.update(|i| *i = (*i).min(max_idx));
            self.editing_el_id.set(None);
            self.typing_snapshot_taken.set(false);
            self.persist();
        }
    }

    pub fn redo(self) {
        let cur = self.deck.get_untracked();
        let mut restored = None;
        self.history.update(|h| {
            restored = h.redo(cur);
        });
        if let Some(next) = restored {
            let max_idx = next.slides.len().saturating_sub(1);
            self.deck.set(next);
            self.current_slide_idx.update(|i| *i = (*i).min(max_idx));
            self.editing_el_id.set(None);
            self.typing_snapshot_taken.set(false);
            self.persist();
        }
    }
}
