/// Generic bounded undo/redo history stack with deduplication.
#[derive(Debug, Clone)]
pub struct HistoryStack<T: Clone + PartialEq> {
    undo_stack: Vec<T>,
    redo_stack: Vec<T>,
    max_depth: usize,
}

impl<T: Clone + PartialEq> Default for HistoryStack<T> {
    fn default() -> Self {
        Self::new(100)
    }
}

impl<T: Clone + PartialEq> HistoryStack<T> {
    pub fn new(max_depth: usize) -> Self {
        Self {
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            max_depth: max_depth.max(1),
        }
    }

    /// Record a previous state before applying a mutation.
    /// Deduplicates identical consecutive snapshots and clears the redo stack.
    pub fn push(&mut self, prev_state: T) {
        if self.undo_stack.last() == Some(&prev_state) {
            return;
        }
        self.undo_stack.push(prev_state);
        if self.undo_stack.len() > self.max_depth {
            let excess = self.undo_stack.len() - self.max_depth;
            self.undo_stack.drain(0..excess);
        }
        self.redo_stack.clear();
    }

    /// Undo: restores the most recent saved state, pushing `current` onto redo.
    pub fn undo(&mut self, current: T) -> Option<T> {
        let prev = self.undo_stack.pop()?;
        if self.redo_stack.last() != Some(&current) {
            self.redo_stack.push(current);
            if self.redo_stack.len() > self.max_depth {
                self.redo_stack.remove(0);
            }
        }
        Some(prev)
    }

    /// Redo: restores the most recently undone state, pushing `current` onto undo.
    pub fn redo(&mut self, current: T) -> Option<T> {
        let next = self.redo_stack.pop()?;
        if self.undo_stack.last() != Some(&current) {
            self.undo_stack.push(current);
            if self.undo_stack.len() > self.max_depth {
                self.undo_stack.remove(0);
            }
        }
        Some(next)
    }

    pub fn can_undo(&self) -> bool {
        !self.undo_stack.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo_stack.is_empty()
    }

    pub fn undo_len(&self) -> usize {
        self.undo_stack.len()
    }

    pub fn redo_len(&self) -> usize {
        self.redo_stack.len()
    }

    pub fn clear(&mut self) {
        self.undo_stack.clear();
        self.redo_stack.clear();
    }
}
