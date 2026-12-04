import { parseCellKey } from './types';

export interface SymbolicRangeDep {
  sheet: string;
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export interface TopoResult {
  order: string[];
  cycleNodes: Set<string>;
  cyclePaths: Record<string, string[]>;
}

export class DependencyGraph {
  /** cellKey -> set of cellKeys it directly reads */
  private forward = new Map<string, Set<string>>();
  /** cellKey -> set of cellKeys that directly read it */
  private reverse = new Map<string, Set<string>>();
  /** cellKey -> large ranges (> 4096 cells) tracked symbolically */
  private largeRanges = new Map<string, SymbolicRangeDep[]>();

  clear(): void {
    this.forward.clear();
    this.reverse.clear();
    this.largeRanges.clear();
  }

  removeCell(cellKey: string): void {
    const prev = this.forward.get(cellKey);
    if (prev) {
      for (const dep of prev) {
        const rev = this.reverse.get(dep);
        if (rev) {
          rev.delete(cellKey);
          if (rev.size === 0) this.reverse.delete(dep);
        }
      }
      this.forward.delete(cellKey);
    }
    this.largeRanges.delete(cellKey);
  }

  setDependencies(
    cellKey: string,
    directDeps: Iterable<string>,
    symbolicRanges: SymbolicRangeDep[] = [],
  ): void {
    this.removeCell(cellKey);
    const depSet = new Set<string>(directDeps);
    if (depSet.size > 0) {
      this.forward.set(cellKey, depSet);
      for (const dep of depSet) {
        let rev = this.reverse.get(dep);
        if (!rev) {
          rev = new Set<string>();
          this.reverse.set(dep, rev);
        }
        rev.add(cellKey);
      }
    }
    if (symbolicRanges.length > 0) {
      this.largeRanges.set(cellKey, symbolicRanges);
    }
  }

  getDirectDependencies(cellKey: string): ReadonlySet<string> {
    return this.forward.get(cellKey) ?? EMPTY_SET;
  }

  getDirectDependents(cellKey: string): ReadonlySet<string> {
    return this.reverse.get(cellKey) ?? EMPTY_SET;
  }

  /**
   * Computes all cells affected by edits to `changedKeys` plus any `volatileKeys`,
   * via BFS over reverse edges and symbolic large-range containment.
   */
  getDirtyClosure(changedKeys: Iterable<string>, volatileKeys: Iterable<string> = []): Set<string> {
    const dirty = new Set<string>();
    const queue: string[] = [];

    const enqueue = (k: string) => {
      if (!dirty.has(k)) {
        dirty.add(k);
        queue.push(k);
      }
    };

    for (const k of changedKeys) enqueue(k);
    for (const k of volatileKeys) enqueue(k);

    let head = 0;
    while (head < queue.length) {
      const current = queue[head++];

      const directDependents = this.reverse.get(current);
      if (directDependents) {
        for (const dep of directDependents) {
          enqueue(dep);
        }
      }

      // Check symbolic large-range dependents
      if (this.largeRanges.size > 0) {
        const parsed = parseCellKey(current);
        if (parsed) {
          for (const [owner, ranges] of this.largeRanges.entries()) {
            if (dirty.has(owner)) continue;
            for (const r of ranges) {
              if (
                r.sheet === parsed.sheet &&
                parsed.row >= r.startRow &&
                parsed.row <= r.endRow &&
                parsed.col >= r.startCol &&
                parsed.col <= r.endCol
              ) {
                enqueue(owner);
                break;
              }
            }
          }
        }
      }
    }

    return dirty;
  }

  /**
   * Deterministic Kahn's topological sort on `nodes`.
   * Any node remaining unvisited is part of or downstream of a cycle;
   * runs DFS to extract the exact human-readable cycle chain (`A1 -> B1 -> A1`).
   */
  topoSortAndDetectCycles(nodes: Set<string>): TopoResult {
    const sortedNodes = Array.from(nodes).sort();
    const inDegree = new Map<string, number>();
    const subForward = new Map<string, string[]>();
    const subReverse = new Map<string, string[]>();

    for (const n of sortedNodes) {
      inDegree.set(n, 0);
      subForward.set(n, []);
      subReverse.set(n, []);
    }

    // Build subgraph edges: if A depends on B (both in `nodes`), then B must evaluate before A
    for (const n of sortedNodes) {
      const deps = this.forward.get(n);
      if (deps) {
        const validDeps = Array.from(deps)
          .filter((d) => nodes.has(d))
          .sort();
        for (const d of validDeps) {
          subForward.get(n)!.push(d);
          subReverse.get(d)!.push(n);
          inDegree.set(n, (inDegree.get(n) ?? 0) + 1);
        }
      }

      // Include symbolic large-range dependencies within `nodes`
      const ranges = this.largeRanges.get(n);
      if (ranges && ranges.length > 0) {
        for (const candidate of sortedNodes) {
          if (subForward.get(n)!.includes(candidate)) continue;
          const parsed = parseCellKey(candidate);
          if (!parsed) continue;
          const hit = ranges.some(
            (r) =>
              r.sheet === parsed.sheet &&
              parsed.row >= r.startRow &&
              parsed.row <= r.endRow &&
              parsed.col >= r.startCol &&
              parsed.col <= r.endCol,
          );
          if (hit) {
            subForward.get(n)!.push(candidate);
            subReverse.get(candidate)!.push(n);
            inDegree.set(n, (inDegree.get(n) ?? 0) + 1);
          }
        }
      }
    }

    const ready: string[] = [];
    for (const n of sortedNodes) {
      if ((inDegree.get(n) ?? 0) === 0) {
        ready.push(n);
      }
    }

    const order: string[] = [];
    while (ready.length > 0) {
      // Deterministic lexicographical pop
      const current = ready.shift()!;
      order.push(current);

      for (const dependent of subReverse.get(current) ?? []) {
        const nextDeg = (inDegree.get(dependent) ?? 1) - 1;
        inDegree.set(dependent, nextDeg);
        if (nextDeg === 0) {
          // Insert maintaining sorted order
          const insertIdx = ready.findIndex((x) => x > dependent);
          if (insertIdx === -1) ready.push(dependent);
          else ready.splice(insertIdx, 0, dependent);
        }
      }
    }

    const cycleNodes = new Set<string>();
    const cyclePaths: Record<string, string[]> = {};

    if (order.length < sortedNodes.length) {
      const visitedInOrder = new Set(order);
      for (const n of sortedNodes) {
        if (!visitedInOrder.has(n)) {
          cycleNodes.add(n);
        }
      }

      for (const n of cycleNodes) {
        const chain = findCyclePath(n, subForward, cycleNodes);
        cyclePaths[n] = chain.map(formatCompactKey);
      }
    }

    return { order, cycleNodes, cyclePaths };
  }
}

const EMPTY_SET: ReadonlySet<string> = new Set();

function findCyclePath(
  start: string,
  forward: Map<string, string[]>,
  cycleNodes: Set<string>,
): string[] {
  const path: string[] = [];
  const indexInPath = new Map<string, number>();
  const visited = new Set<string>();

  const dfs = (node: string): string[] | null => {
    indexInPath.set(node, path.length);
    path.push(node);

    const neighbors = forward.get(node) ?? [];
    for (const next of neighbors) {
      if (!cycleNodes.has(next)) continue;
      if (indexInPath.has(next)) {
        const startIdx = indexInPath.get(next)!;
        return [...path.slice(startIdx), next];
      }
      if (!visited.has(next)) {
        const found = dfs(next);
        if (found) return found;
      }
    }

    path.pop();
    indexInPath.delete(node);
    visited.add(node);
    return null;
  };

  return dfs(start) ?? [start, start];
}

function formatCompactKey(key: string): string {
  const parsed = parseCellKey(key);
  return parsed ? parsed.cell : key;
}
