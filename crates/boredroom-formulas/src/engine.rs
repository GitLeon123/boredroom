use crate::ast::{Expr, RefTarget};
use crate::functions::{eval_expr, EvalCtx};
use crate::parser::parse_formula;
use crate::types::{
    CellCoord, CellRange, CellValue, FormulaError, FormulaSideEffect, RecalcReport, SheetCoord,
};
use chrono::NaiveDateTime;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

pub const DEFAULT_SHEET_NAME: &str = "Sheet1";

/// Stored state for a single cell inside a `SheetGrid`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CellEntry {
    pub raw: String,
    #[serde(skip)]
    pub parsed: Option<Result<Expr, FormulaError>>,
    pub value: CellValue,
}

impl CellEntry {
    pub fn is_formula(&self) -> bool {
        self.raw.trim_start().starts_with('=')
    }
}

/// A single worksheet storing raw inputs, cached ASTs, and evaluated values.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SheetGrid {
    pub name: String,
    pub cells: BTreeMap<CellCoord, CellEntry>,
}

impl SheetGrid {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            cells: BTreeMap::new(),
        }
    }

    pub fn get_entry(&self, coord: CellCoord) -> Option<&CellEntry> {
        self.cells.get(&coord)
    }

    pub fn get_raw(&self, coord: CellCoord) -> &str {
        self.cells
            .get(&coord)
            .map(|e| e.raw.as_str())
            .unwrap_or("")
    }

    pub fn get_value(&self, coord: CellCoord) -> CellValue {
        self.cells
            .get(&coord)
            .map(|e| e.value.clone())
            .unwrap_or(CellValue::Empty)
    }

    pub fn get_display(&self, coord: CellCoord) -> String {
        self.get_value(coord).to_display_string()
    }

    pub fn populated_coords(&self) -> impl Iterator<Item = CellCoord> + '_ {
        self.cells.keys().copied()
    }
}

/// Multi-sheet dependency-graph spreadsheet calculation engine for Cellmate.
#[derive(Debug, Clone)]
pub struct FormulaEngine {
    active_sheet: String,
    sheets: HashMap<String, SheetGrid>,
    /// Forward dependencies: cell -> set of cells it directly depends on.
    deps: HashMap<SheetCoord, HashSet<SheetCoord>>,
    /// Reverse dependencies: cell -> set of cells that depend on it.
    reverse_deps: HashMap<SheetCoord, HashSet<SheetCoord>>,
    /// Large ranges (>4096 cells) tracked symbolically so huge ranges never OOM.
    large_range_deps: HashMap<SheetCoord, Vec<(String, CellRange)>>,
    rng_state: u64,
    synergy_counter: usize,
    pending_side_effects: Vec<FormulaSideEffect>,
    fixed_now: Option<NaiveDateTime>,
}

impl Default for FormulaEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl FormulaEngine {
    pub fn new() -> Self {
        let mut sheets = HashMap::new();
        sheets.insert(
            DEFAULT_SHEET_NAME.to_string(),
            SheetGrid::new(DEFAULT_SHEET_NAME),
        );
        Self {
            active_sheet: DEFAULT_SHEET_NAME.to_string(),
            sheets,
            deps: HashMap::new(),
            reverse_deps: HashMap::new(),
            large_range_deps: HashMap::new(),
            rng_state: 0xB0ED_2004_CAFE_BABE,
            synergy_counter: 0,
            pending_side_effects: Vec::new(),
            fixed_now: None,
        }
    }

    /// Build a `FormulaEngine` from a list of `(coord, raw_input)` pairs on the default sheet
    /// and perform a full recalculation.
    pub fn from_cells<I, S>(cells: I) -> Self
    where
        I: IntoIterator<Item = (CellCoord, S)>,
        S: Into<String>,
    {
        let mut engine = Self::new();
        for (coord, raw) in cells {
            engine.set_cell_no_recalc(DEFAULT_SHEET_NAME, coord, raw.into());
        }
        engine.recalculate_all();
        engine
    }

    /// Pin the clock for deterministic `TODAY()` / `NOW()` testing.
    pub fn set_fixed_now(&mut self, dt: Option<NaiveDateTime>) {
        self.fixed_now = dt;
    }

    /// Seed the deterministic PRNG for `RAND()` / `RANDBETWEEN()`.
    pub fn set_rng_seed(&mut self, seed: u64) {
        self.rng_state = if seed == 0 { 1 } else { seed };
    }

    pub fn active_sheet(&self) -> &str {
        &self.active_sheet
    }

    pub fn set_active_sheet(&mut self, name: &str) -> bool {
        if self.sheets.contains_key(name) {
            self.active_sheet = name.to_string();
            true
        } else {
            false
        }
    }

    pub fn add_sheet(&mut self, name: impl Into<String>) -> bool {
        let name = name.into();
        if self.sheets.contains_key(&name) {
            return false;
        }
        self.sheets.insert(name.clone(), SheetGrid::new(name));
        true
    }

    pub fn remove_sheet(&mut self, name: &str) -> bool {
        if self.sheets.len() <= 1 || !self.sheets.contains_key(name) {
            return false;
        }
        self.sheets.remove(name);
        if self.active_sheet == name {
            if let Some(first) = self.sheets.keys().next().cloned() {
                self.active_sheet = first;
            }
        }
        self.rebuild_dependency_graph();
        self.recalculate_all();
        true
    }

    pub fn sheet_names(&self) -> Vec<String> {
        let mut names: Vec<String> = self.sheets.keys().cloned().collect();
        names.sort();
        names
    }

    pub fn sheet(&self, name: &str) -> Option<&SheetGrid> {
        self.sheets.get(name)
    }

    pub fn active_grid(&self) -> &SheetGrid {
        self.sheets
            .get(&self.active_sheet)
            .expect("active sheet always exists")
    }

    /// Drain any side effects (such as `=CONFETTI()`) accumulated since the last drain.
    pub fn take_side_effects(&mut self) -> Vec<FormulaSideEffect> {
        std::mem::take(&mut self.pending_side_effects)
    }

    /// Set a cell on the active sheet and recalculate affected cells.
    pub fn set_cell(&mut self, coord: CellCoord, raw: impl Into<String>) -> RecalcReport {
        let sheet = self.active_sheet.clone();
        self.set_sheet_cell(&sheet, coord, raw)
    }

    /// Set a cell on the active sheet using A1 notation (e.g. `"B2"`).
    pub fn set_cell_a1(&mut self, a1: &str, raw: impl Into<String>) -> Option<RecalcReport> {
        let coord = CellCoord::from_a1(a1)?;
        Some(self.set_cell(coord, raw))
    }

    /// Set a cell on a specific sheet (creating the sheet if absent) and recalculate affected cells.
    pub fn set_sheet_cell(
        &mut self,
        sheet: &str,
        coord: CellCoord,
        raw: impl Into<String>,
    ) -> RecalcReport {
        if !self.sheets.contains_key(sheet) {
            self.sheets
                .insert(sheet.to_string(), SheetGrid::new(sheet.to_string()));
        }
        let target = SheetCoord::new(sheet, coord);
        let previously_cyclic = self.collect_currently_cyclic_cells();
        self.set_cell_no_recalc(sheet, coord, raw.into());
        self.recalculate_from(&target, previously_cyclic)
    }

    /// Clear a cell on the active sheet and recalculate dependents.
    pub fn clear_cell(&mut self, coord: CellCoord) -> RecalcReport {
        self.set_cell(coord, "")
    }

    pub fn get_value(&self, coord: CellCoord) -> CellValue {
        self.get_sheet_value(&self.active_sheet, coord)
    }

    pub fn get_value_a1(&self, a1: &str) -> Option<CellValue> {
        let coord = CellCoord::from_a1(a1)?;
        Some(self.get_value(coord))
    }

    pub fn get_sheet_value(&self, sheet: &str, coord: CellCoord) -> CellValue {
        self.sheets
            .get(sheet)
            .map(|g| g.get_value(coord))
            .unwrap_or(CellValue::Empty)
    }

    pub fn get_raw(&self, coord: CellCoord) -> &str {
        self.get_sheet_raw(&self.active_sheet, coord)
    }

    pub fn get_raw_a1(&self, a1: &str) -> Option<&str> {
        let coord = CellCoord::from_a1(a1)?;
        Some(self.get_raw(coord))
    }

    pub fn get_sheet_raw(&self, sheet: &str, coord: CellCoord) -> &str {
        self.sheets
            .get(sheet)
            .map(|g| g.get_raw(coord))
            .unwrap_or("")
    }

    pub fn get_display(&self, coord: CellCoord) -> String {
        self.get_value(coord).to_display_string()
    }

    pub fn get_display_a1(&self, a1: &str) -> Option<String> {
        let coord = CellCoord::from_a1(a1)?;
        Some(self.get_display(coord))
    }

    /// Direct precedent cells referenced by `coord` on the active sheet.
    pub fn dependencies_of(&self, coord: CellCoord) -> Vec<SheetCoord> {
        let key = SheetCoord::new(&self.active_sheet, coord);
        let mut out: Vec<SheetCoord> = self
            .deps
            .get(&key)
            .map(|s| s.iter().cloned().collect())
            .unwrap_or_default();
        out.sort();
        out
    }

    /// Direct dependent cells that reference `coord` on the active sheet.
    pub fn dependents_of(&self, coord: CellCoord) -> Vec<SheetCoord> {
        let key = SheetCoord::new(&self.active_sheet, coord);
        let mut out: Vec<SheetCoord> = self
            .reverse_deps
            .get(&key)
            .map(|s| s.iter().cloned().collect())
            .unwrap_or_default();
        out.sort();
        out
    }

    /// Evaluate an ad-hoc formula string against the current workbook without mutating cells.
    pub fn evaluate_adhoc(&mut self, formula: &str) -> CellValue {
        match parse_formula(formula) {
            Ok(expr) => {
                let mut effects = Vec::new();
                let val = {
                    let mut ctx = EvalCtx {
                        current_sheet: &self.active_sheet,
                        current_cell: CellCoord::new(0, 0),
                        sheets: &self.sheets,
                        rng_state: &mut self.rng_state,
                        synergy_counter: &mut self.synergy_counter,
                        side_effects: &mut effects,
                        fixed_now: self.fixed_now,
                    };
                    eval_expr(&expr, &mut ctx)
                };
                self.pending_side_effects.extend(effects);
                val
            }
            Err(e) => CellValue::Error(e),
        }
    }

    /// Recalculate every formula cell across all sheets in topological order.
    pub fn recalculate_all(&mut self) -> RecalcReport {
        let mut all_formulas: HashSet<SheetCoord> = HashSet::new();
        for (sheet_name, grid) in &self.sheets {
            for (&coord, entry) in &grid.cells {
                if entry.is_formula() {
                    all_formulas.insert(SheetCoord::new(sheet_name, coord));
                }
            }
        }
        self.recalculate_subset(all_formulas)
    }

    fn set_cell_no_recalc(&mut self, sheet: &str, coord: CellCoord, raw: String) {
        let sc = SheetCoord::new(sheet, coord);
        self.remove_cell_deps(&sc);

        let grid = self
            .sheets
            .entry(sheet.to_string())
            .or_insert_with(|| SheetGrid::new(sheet.to_string()));

        if raw.is_empty() {
            grid.cells.remove(&coord);
            return;
        }

        if raw.trim_start().starts_with('=') {
            let parsed = parse_formula(&raw);
            let mut direct_deps = HashSet::new();
            let mut large_ranges = Vec::new();

            if let Ok(ref expr) = parsed {
                let mut refs = Vec::new();
                expr.collect_references(&mut refs);
                for target in refs {
                    match target {
                        RefTarget::Cell(r) => {
                            let ref_coord = r.coord();
                            let ref_sheet = r.sheet.unwrap_or_else(|| sheet.to_string());
                            direct_deps.insert(SheetCoord::new(ref_sheet, ref_coord));
                        }
                        RefTarget::Range(rng) => {
                            let ref_sheet = rng
                                .sheet
                                .clone()
                                .unwrap_or_else(|| sheet.to_string());
                            if rng.cell_count() <= 4096 {
                                for c in rng.iter_coords() {
                                    direct_deps.insert(SheetCoord::new(ref_sheet.clone(), c));
                                }
                            } else {
                                large_ranges.push((ref_sheet, rng));
                            }
                        }
                    }
                }
            }

            let initial_val = match &parsed {
                Ok(_) => CellValue::Empty,
                Err(e) => CellValue::Error(e.clone()),
            };

            grid.cells.insert(
                coord,
                CellEntry {
                    raw,
                    parsed: Some(parsed),
                    value: initial_val,
                },
            );

            if !direct_deps.is_empty() {
                for dep in &direct_deps {
                    self.reverse_deps
                        .entry(dep.clone())
                        .or_default()
                        .insert(sc.clone());
                }
                self.deps.insert(sc.clone(), direct_deps);
            }
            if !large_ranges.is_empty() {
                self.large_range_deps.insert(sc, large_ranges);
            }
        } else {
            let value = CellValue::parse_raw_input(&raw);
            grid.cells.insert(
                coord,
                CellEntry {
                    raw,
                    parsed: None,
                    value,
                },
            );
        }
    }

    fn remove_cell_deps(&mut self, sc: &SheetCoord) {
        if let Some(old_deps) = self.deps.remove(sc) {
            for dep in old_deps {
                if let Some(rev) = self.reverse_deps.get_mut(&dep) {
                    rev.remove(sc);
                    if rev.is_empty() {
                        self.reverse_deps.remove(&dep);
                    }
                }
            }
        }
        self.large_range_deps.remove(sc);
    }

    fn rebuild_dependency_graph(&mut self) {
        self.deps.clear();
        self.reverse_deps.clear();
        self.large_range_deps.clear();

        let snapshot: Vec<(String, CellCoord, String)> = self
            .sheets
            .iter()
            .flat_map(|(name, grid)| {
                grid.cells
                    .iter()
                    .map(move |(&coord, entry)| (name.clone(), coord, entry.raw.clone()))
            })
            .collect();

        for (sheet, coord, raw) in snapshot {
            self.set_cell_no_recalc(&sheet, coord, raw);
        }
    }

    fn collect_currently_cyclic_cells(&self) -> HashSet<SheetCoord> {
        let mut out = HashSet::new();
        for (sheet_name, grid) in &self.sheets {
            for (&coord, entry) in &grid.cells {
                if matches!(
                    entry.value,
                    CellValue::Error(ref e) if e.kind == crate::types::FormulaErrorKind::Cycle
                ) {
                    out.insert(SheetCoord::new(sheet_name, coord));
                }
            }
        }
        out
    }

    fn recalculate_from(
        &mut self,
        root: &SheetCoord,
        previously_cyclic: HashSet<SheetCoord>,
    ) -> RecalcReport {
        // BFS over reverse dependencies to find every potentially affected formula cell
        let mut affected: HashSet<SheetCoord> = HashSet::new();
        let mut queue: VecDeque<SheetCoord> = VecDeque::new();

        queue.push_back(root.clone());
        for c in previously_cyclic {
            queue.push_back(c);
        }

        // Also include volatile formula cells
        for (sheet_name, grid) in &self.sheets {
            for (&coord, entry) in &grid.cells {
                if let Some(Ok(ref expr)) = entry.parsed {
                    if expr.is_volatile() {
                        queue.push_back(SheetCoord::new(sheet_name, coord));
                    }
                }
            }
        }

        while let Some(cur) = queue.pop_front() {
            if !affected.insert(cur.clone()) {
                continue;
            }
            if let Some(dependents) = self.reverse_deps.get(&cur) {
                for dep in dependents {
                    if !affected.contains(dep) {
                        queue.push_back(dep.clone());
                    }
                }
            }
            // Check large-range dependents
            for (owner, ranges) in &self.large_range_deps {
                if affected.contains(owner) {
                    continue;
                }
                for (r_sheet, rng) in ranges {
                    if r_sheet == &cur.sheet {
                        let (r0, c0, r1, c1) = rng.bounds();
                        if cur.coord.row >= r0
                            && cur.coord.row <= r1
                            && cur.coord.col >= c0
                            && cur.coord.col <= c1
                        {
                            queue.push_back(owner.clone());
                            break;
                        }
                    }
                }
            }
        }

        // Keep only formula cells in the recalculation set (non-formulas already have their parsed value)
        affected.retain(|sc| {
            self.sheets
                .get(&sc.sheet)
                .and_then(|g| g.cells.get(&sc.coord))
                .map_or(false, CellEntry::is_formula)
        });

        self.recalculate_subset(affected)
    }

    fn recalculate_subset(&mut self, subset: HashSet<SheetCoord>) -> RecalcReport {
        let mut report = RecalcReport::default();
        if subset.is_empty() {
            return report;
        }

        // Build induced subgraph in-degrees for Kahn's topological sort
        let mut in_degree: HashMap<SheetCoord, usize> = HashMap::with_capacity(subset.len());
        let mut adj: HashMap<SheetCoord, Vec<SheetCoord>> = HashMap::with_capacity(subset.len());

        for node in &subset {
            in_degree.entry(node.clone()).or_insert(0);
            let mut dep_count = 0usize;

            if let Some(node_deps) = self.deps.get(node) {
                for dep in node_deps {
                    if subset.contains(dep) {
                        dep_count += 1;
                        adj.entry(dep.clone()).or_default().push(node.clone());
                    }
                }
            }
            if let Some(ranges) = self.large_range_deps.get(node) {
                for other in &subset {
                    let in_large = ranges.iter().any(|(r_sheet, rng)| {
                        if r_sheet != &other.sheet {
                            return false;
                        }
                        let (r0, c0, r1, c1) = rng.bounds();
                        other.coord.row >= r0
                            && other.coord.row <= r1
                            && other.coord.col >= c0
                            && other.coord.col <= c1
                    });
                    if in_large {
                        let already_counted = self
                            .deps
                            .get(node)
                            .map_or(false, |d| d.contains(other));
                        if !already_counted {
                            dep_count += 1;
                            adj.entry(other.clone()).or_default().push(node.clone());
                        }
                    }
                }
            }

            in_degree.insert(node.clone(), dep_count);
        }

        // Deterministic queue order
        let mut ready: Vec<SheetCoord> = in_degree
            .iter()
            .filter_map(|(k, &deg)| if deg == 0 { Some(k.clone()) } else { None })
            .collect();
        ready.sort();
        let mut queue: VecDeque<SheetCoord> = ready.into();

        let mut processed: HashSet<SheetCoord> = HashSet::with_capacity(subset.len());

        while let Some(sc) = queue.pop_front() {
            processed.insert(sc.clone());
            self.evaluate_single_cell(&sc, &mut report);

            if let Some(dependents) = adj.get(&sc) {
                let mut next_ready = Vec::new();
                for dep in dependents {
                    if let Some(deg) = in_degree.get_mut(dep) {
                        *deg -= 1;
                        if *deg == 0 {
                            next_ready.push(dep.clone());
                        }
                    }
                }
                next_ready.sort();
                for n in next_ready {
                    queue.push_back(n);
                }
            }
        }

        // Any unprocessed cells are in or downstream of a dependency cycle!
        let mut remaining: Vec<SheetCoord> = subset
            .into_iter()
            .filter(|sc| !processed.contains(sc))
            .collect();
        remaining.sort();

        if !remaining.is_empty() {
            let remaining_set: HashSet<SheetCoord> = remaining.iter().cloned().collect();
            for sc in &remaining {
                let chain = self.find_cycle_chain(sc, &remaining_set);
                let err = FormulaError::cycle(&chain);
                if let Some(grid) = self.sheets.get_mut(&sc.sheet) {
                    if let Some(entry) = grid.cells.get_mut(&sc.coord) {
                        entry.value = CellValue::Error(err);
                    }
                }
                report.cyclic_cells.push(sc.clone());
            }
        }

        self.pending_side_effects
            .extend(report.side_effects.clone());
        report
    }

    fn evaluate_single_cell(&mut self, sc: &SheetCoord, report: &mut RecalcReport) {
        let parsed_clone = self
            .sheets
            .get(&sc.sheet)
            .and_then(|g| g.cells.get(&sc.coord))
            .and_then(|e| e.parsed.clone());

        let new_val = match parsed_clone {
            Some(Ok(expr)) => {
                let mut effects = Vec::new();
                let val = {
                    let mut ctx = EvalCtx {
                        current_sheet: &sc.sheet,
                        current_cell: sc.coord,
                        sheets: &self.sheets,
                        rng_state: &mut self.rng_state,
                        synergy_counter: &mut self.synergy_counter,
                        side_effects: &mut effects,
                        fixed_now: self.fixed_now,
                    };
                    eval_expr(&expr, &mut ctx)
                };
                report.side_effects.extend(effects);
                val
            }
            Some(Err(err)) => CellValue::Error(err),
            None => return,
        };

        if let Some(grid) = self.sheets.get_mut(&sc.sheet) {
            if let Some(entry) = grid.cells.get_mut(&sc.coord) {
                entry.value = new_val;
            }
        }
        report.evaluated_cells.push(sc.clone());
    }

    fn find_cycle_chain(&self, start: &SheetCoord, pool: &HashSet<SheetCoord>) -> Vec<String> {
        let mut path: Vec<SheetCoord> = Vec::new();
        let mut on_stack: HashMap<SheetCoord, usize> = HashMap::new();
        let mut visited: HashSet<SheetCoord> = HashSet::new();

        fn dfs(
            node: &SheetCoord,
            pool: &HashSet<SheetCoord>,
            deps: &HashMap<SheetCoord, HashSet<SheetCoord>>,
            path: &mut Vec<SheetCoord>,
            on_stack: &mut HashMap<SheetCoord, usize>,
            visited: &mut HashSet<SheetCoord>,
        ) -> Option<Vec<SheetCoord>> {
            on_stack.insert(node.clone(), path.len());
            path.push(node.clone());
            visited.insert(node.clone());

            if let Some(nexts) = deps.get(node) {
                let mut sorted: Vec<&SheetCoord> =
                    nexts.iter().filter(|n| pool.contains(*n)).collect();
                sorted.sort();
                for next in sorted {
                    if let Some(&idx) = on_stack.get(next) {
                        let mut cycle = path[idx..].to_vec();
                        cycle.push(next.clone());
                        return Some(cycle);
                    }
                    if !visited.contains(next) {
                        if let Some(found) = dfs(next, pool, deps, path, on_stack, visited) {
                            return Some(found);
                        }
                    }
                }
            }

            path.pop();
            on_stack.remove(node);
            None
        }

        let format_coord = |sc: &SheetCoord| -> String {
            if sc.sheet == self.active_sheet {
                sc.coord.to_a1()
            } else {
                sc.to_string()
            }
        };

        if let Some(cycle) = dfs(start, pool, &self.deps, &mut path, &mut on_stack, &mut visited) {
            cycle.iter().map(format_coord).collect()
        } else {
            vec![format_coord(start)]
        }
    }
}
