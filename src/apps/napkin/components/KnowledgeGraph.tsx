import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Filter,
  Hash,
  Maximize2,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { NapkinNote } from '@/core';
import { extractSnippet, extractWikilinks } from '../markdown';
import { getNotebookColor } from '../templates';

interface GraphNode {
  id: string;
  title: string;
  notebook: string;
  tags: string[];
  pinned: boolean;
  color: string;
  degree: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: 'wikilink' | 'tag';
  label?: string;
}

type OrphanFilter = 'all' | 'connected' | 'orphans';

function buildGraphModel(
  notes: readonly NapkinNote[],
  notebooks: readonly string[],
  includeTags: boolean,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const byTitle = new Map<string, NapkinNote>();
  for (const n of notes) {
    const key = n.title.trim().toLowerCase();
    if (key) byTitle.set(key, n);
  }

  const edges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();
  const degreeMap = new Map<string, number>();

  const bump = (id: string) => degreeMap.set(id, (degreeMap.get(id) ?? 0) + 1);

  // Wikilink edges
  for (const n of notes) {
    const links = extractWikilinks(n.markdown);
    for (const targetTitle of links) {
      const target = byTitle.get(targetTitle.toLowerCase());
      if (!target || target.id === n.id) continue;
      const key = `wl:${n.id}->${target.id}`;
      if (edgeKeys.has(key)) continue;
      edgeKeys.add(key);
      edges.push({ id: key, source: n.id, target: target.id, kind: 'wikilink' });
      bump(n.id);
      bump(target.id);
    }
  }

  // Shared tag edges
  if (includeTags) {
    for (let i = 0; i < notes.length; i++) {
      for (let j = i + 1; j < notes.length; j++) {
        const a = notes[i];
        const b = notes[j];
        const shared = a.tags.filter((t) => b.tags.includes(t));
        if (shared.length > 0) {
          const key = `tag:${a.id}<->${b.id}`;
          edges.push({
            id: key,
            source: a.id,
            target: b.id,
            kind: 'tag',
            label: `#${shared[0]}`,
          });
          bump(a.id);
          bump(b.id);
        }
      }
    }
  }

  const count = Math.max(1, notes.length);
  const radius = Math.min(220, 75 + count * 18);
  const nodes: GraphNode[] = notes.map((n, idx) => {
    const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
    return {
      id: n.id,
      title: n.title.trim() || 'Untitled note',
      notebook: n.notebook,
      tags: n.tags,
      pinned: n.pinned,
      color: getNotebookColor(n.notebook, notebooks),
      degree: degreeMap.get(n.id) ?? 0,
      x: 420 + Math.cos(angle) * radius,
      y: 280 + Math.sin(angle) * radius,
      vx: 0,
      vy: 0,
    };
  });

  return { nodes, edges };
}

export interface KnowledgeGraphProps {
  notes: readonly NapkinNote[];
  notebooks: readonly string[];
  activeNoteId: string | null;
  onSelectNote: (noteId: string) => void;
}

export function KnowledgeGraph({
  notes,
  notebooks,
  activeNoteId,
  onSelectNote,
}: KnowledgeGraphProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [search, setSearch] = useState('');
  const [showTagLinks, setShowTagLinks] = useState(true);
  const [orphanFilter, setOrphanFilter] = useState<OrphanFilter>('all');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const model = useMemo(
    () => buildGraphModel(notes, notebooks, showTagLinks),
    [notes, notebooks, showTagLinks],
  );

  // Filtered nodes & edges
  const visibleModel = useMemo(() => {
    const filteredNodes = model.nodes.filter((n) => {
      if (orphanFilter === 'connected') return n.degree > 0;
      if (orphanFilter === 'orphans') return n.degree === 0;
      return true;
    });
    const visibleIds = new Set(filteredNodes.map((n) => n.id));
    const filteredEdges = model.edges.filter(
      (e) => visibleIds.has(e.source) && visibleIds.has(e.target),
    );
    return { nodes: filteredNodes, edges: filteredEdges };
  }, [model, orphanFilter]);

  // Physics positions kept in mutable ref + rendered via tick state
  const simNodesRef = useRef<Map<string, GraphNode>>(new Map());
  const draggingRef = useRef<{
    kind: 'node' | 'pan';
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  } | null>(null);
  const energyRef = useRef(1);
  const [, setTick] = useState(0);

  // Sync simulation map when visible nodes change
  useEffect(() => {
    const prev = simNodesRef.current;
    const next = new Map<string, GraphNode>();
    for (const node of visibleModel.nodes) {
      const existing = prev.get(node.id);
      if (existing) {
        next.set(node.id, {
          ...node,
          x: existing.x,
          y: existing.y,
          vx: existing.vx,
          vy: existing.vy,
        });
      } else {
        next.set(node.id, { ...node });
      }
    }
    simNodesRef.current = next;
    energyRef.current = 1;
    setTick((t) => t + 1);
  }, [visibleModel.nodes, visibleModel.edges]);

  // Smooth damped force-directed simulation loop
  useEffect(() => {
    let rafId = 0;
    let mounted = true;

    const step = () => {
      if (!mounted) return;
      const map = simNodesRef.current;
      const list = Array.from(map.values());
      const draggingNodeId =
        draggingRef.current?.kind === 'node' ? draggingRef.current.nodeId : undefined;

      if (list.length > 0 && (energyRef.current > 0.004 || draggingNodeId)) {
        const cx = 420;
        const cy = 280;

        // Repulsion
        for (let i = 0; i < list.length; i++) {
          const a = list[i];
          for (let j = i + 1; j < list.length; j++) {
            const b = list[j];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let distSq = dx * dx + dy * dy;
            if (distSq < 1) {
              dx = (i - j + 1) * 0.5;
              dy = 0.5;
              distSq = 1;
            }
            const dist = Math.sqrt(distSq);
            const force = 4200 / (distSq + 180);
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            a.vx -= fx;
            a.vy -= fy;
            b.vx += fx;
            b.vy += fy;
          }
        }

        // Spring attraction along edges
        for (const edge of visibleModel.edges) {
          const a = map.get(edge.source);
          const b = map.get(edge.target);
          if (!a || !b) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
          const targetLen = edge.kind === 'wikilink' ? 145 : 195;
          const k = edge.kind === 'wikilink' ? 0.032 : 0.012;
          const force = (dist - targetLen) * k;
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          a.vx += fx;
          a.vy += fy;
          b.vx -= fx;
          b.vy -= fy;
        }

        // Center gravity & velocity integration
        let totalMotion = 0;
        for (const n of list) {
          if (n.id === draggingNodeId) {
            n.vx = 0;
            n.vy = 0;
            continue;
          }
          n.vx += (cx - n.x) * 0.0085;
          n.vy += (cy - n.y) * 0.0085;
          n.vx *= 0.84;
          n.vy *= 0.84;
          n.x += n.vx;
          n.y += n.vy;
          totalMotion += Math.abs(n.vx) + Math.abs(n.vy);
        }

        energyRef.current = draggingNodeId
          ? 0.5
          : Math.min(1, totalMotion / Math.max(1, list.length * 4));
        setTick((t) => (t + 1) % 100000);
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      mounted = false;
      cancelAnimationFrame(rafId);
    };
  }, [visibleModel.edges]);

  const toSvgCoords = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 420, y: 280 };
    const rect = svg.getBoundingClientRect();
    const vbX = ((clientX - rect.left) / Math.max(1, rect.width)) * 840;
    const vbY = ((clientY - rect.top) / Math.max(1, rect.height)) * 560;
    return {
      x: (vbX - 420 - pan.x) / zoom + 420,
      y: (vbY - 280 - pan.y) / zoom + 280,
    };
  };

  const handleBackgroundPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).closest('[data-graph-node]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = {
      kind: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
    };
  };

  const handleNodePointerDown = (e: React.PointerEvent<SVGGElement>, nodeId: string) => {
    e.stopPropagation();
    svgRef.current?.setPointerCapture(e.pointerId);
    draggingRef.current = {
      kind: 'node',
      nodeId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      moved: false,
    };
    energyRef.current = 0.8;
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }

    if (drag.kind === 'pan') {
      const rect = svgRef.current?.getBoundingClientRect();
      const scaleX = rect ? 840 / Math.max(1, rect.width) : 1;
      const scaleY = rect ? 560 / Math.max(1, rect.height) : 1;
      setPan({
        x: drag.startPanX + dx * scaleX,
        y: drag.startPanY + dy * scaleY,
      });
    } else if (drag.kind === 'node' && drag.nodeId) {
      const node = simNodesRef.current.get(drag.nodeId);
      if (node) {
        const pt = toSvgCoords(e.clientX, e.clientY);
        node.x = pt.x;
        node.y = pt.y;
        energyRef.current = 0.7;
        setTick((t) => (t + 1) % 100000);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    if (svgRef.current?.hasPointerCapture(e.pointerId)) {
      svgRef.current.releasePointerCapture(e.pointerId);
    }
    draggingRef.current = null;
    if (drag.kind === 'node' && drag.nodeId && !drag.moved) {
      onSelectNote(drag.nodeId);
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.4, Math.min(2.5, Number((z * factor).toFixed(2)))));
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    energyRef.current = 0.6;
  };

  const simNodes = Array.from(simNodesRef.current.values());
  const q = search.trim().toLowerCase();

  const matchingSet = useMemo(() => {
    if (!q) return null;
    const direct = new Set<string>();
    for (const n of notes) {
      const hay = `${n.title} ${n.notebook} ${n.tags.join(' ')} ${n.markdown}`.toLowerCase();
      if (hay.includes(q)) direct.add(n.id);
    }
    return direct;
  }, [notes, q]);

  const hoveredNeighbors = useMemo(() => {
    if (!hoveredId) return null;
    const set = new Set<string>([hoveredId]);
    for (const e of visibleModel.edges) {
      if (e.source === hoveredId) set.add(e.target);
      if (e.target === hoveredId) set.add(e.source);
    }
    return set;
  }, [hoveredId, visibleModel.edges]);

  const hoveredNote = hoveredId ? notes.find((n) => n.id === hoveredId) ?? null : null;
  const usedNotebooks = useMemo(
    () => Array.from(new Set(notes.map((n) => n.notebook))),
    [notes],
  );
  const orphanCount = useMemo(
    () => model.nodes.filter((n) => n.degree === 0).length,
    [model.nodes],
  );

  return (
    <div className="nk-graph-pane">
      {/* Graph Toolbar */}
      <div className="nk-graph-toolbar">
        <div className="nk-graph-search">
          <Search size={13} style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            className="nk-graph-search-input"
            placeholder="Highlight nodes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="nk-graph-controls">
          <button
            type="button"
            className="br-btn br-btn-xs br-btn-ghost"
            data-active={showTagLinks}
            onClick={() => setShowTagLinks((v) => !v)}
            title="Show dotted edges between notes sharing a #tag"
          >
            <Hash size={12} /> Tag links
          </button>

          <button
            type="button"
            className="br-btn br-btn-xs br-btn-ghost"
            data-active={orphanFilter !== 'all'}
            onClick={() =>
              setOrphanFilter((f) =>
                f === 'all' ? 'connected' : f === 'connected' ? 'orphans' : 'all',
              )
            }
            title="Cycle filter: All / Connected Only / Orphans Only"
          >
            <Filter size={12} />
            {orphanFilter === 'all'
              ? `All (${model.nodes.length})`
              : orphanFilter === 'connected'
                ? 'Connected'
                : `Orphans (${orphanCount})`}
          </button>

          <span className="br-tool-sep" />

          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.4, Number((z * 0.85).toFixed(2))))}
          >
            <ZoomOut size={14} />
          </button>
          <span className="nk-graph-zoom-label br-tabular">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="Zoom in"
            onClick={() => setZoom((z) => Math.min(2.5, Number((z * 1.18).toFixed(2))))}
          >
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            title="Reset zoom & center"
            onClick={handleResetView}
          >
            <Compass size={14} />
          </button>
        </div>
      </div>

      {/* Force-Directed SVG Stage */}
      <div className="nk-graph-stage">
        {simNodes.length === 0 ? (
          <div className="nk-graph-empty">
            No notes match this graph filter. Try switching back to All or add `[[wikilinks]]` between notes.
          </div>
        ) : (
          <svg
            ref={svgRef}
            className="nk-graph-svg"
            viewBox="0 0 840 560"
            onPointerDown={handleBackgroundPointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
          >
            <defs>
              <marker
                id="nk-graph-arrow"
                viewBox="0 0 10 10"
                refX="18"
                refY="5"
                markerWidth="5.5"
                markerHeight="5.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="var(--text-muted)" />
              </marker>
            </defs>

            <g transform={`translate(${420 + pan.x}, ${280 + pan.y}) scale(${zoom}) translate(-420, -280)`}>
              {/* Edges */}
              {visibleModel.edges.map((edge) => {
                const a = simNodesRef.current.get(edge.source);
                const b = simNodesRef.current.get(edge.target);
                if (!a || !b) return null;
                const dimmed =
                  (hoveredNeighbors && (!hoveredNeighbors.has(a.id) || !hoveredNeighbors.has(b.id))) ||
                  (matchingSet && !matchingSet.has(a.id) && !matchingSet.has(b.id));
                const highlighted =
                  hoveredId && (edge.source === hoveredId || edge.target === hoveredId);
                return (
                  <g key={edge.id} style={{ opacity: dimmed ? 0.14 : highlighted ? 0.95 : 0.6 }}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={
                        highlighted
                          ? 'var(--app-napkin)'
                          : edge.kind === 'wikilink'
                            ? 'var(--text-muted)'
                            : 'var(--border-strong)'
                      }
                      strokeWidth={edge.kind === 'wikilink' ? (highlighted ? 2.2 : 1.5) : 1.2}
                      strokeDasharray={edge.kind === 'tag' ? '4 4' : undefined}
                      markerEnd={edge.kind === 'wikilink' ? 'url(#nk-graph-arrow)' : undefined}
                    />
                  </g>
                );
              })}

              {/* Nodes */}
              {simNodes.map((node) => {
                const isActive = node.id === activeNoteId;
                const isHovered = node.id === hoveredId;
                const isMatched = matchingSet ? matchingSet.has(node.id) : true;
                const isNeighbor = hoveredNeighbors ? hoveredNeighbors.has(node.id) : true;
                const dimmed = !isMatched || !isNeighbor;
                const r = Math.min(18, 9 + Math.min(6, node.degree) * 1.4);

                return (
                  <g
                    key={node.id}
                    data-graph-node="true"
                    transform={`translate(${node.x.toFixed(1)}, ${node.y.toFixed(1)})`}
                    className="nk-graph-node"
                    style={{ opacity: dimmed ? 0.22 : 1 }}
                    onPointerDown={(e) => handleNodePointerDown(e, node.id)}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId((prev) => (prev === node.id ? null : prev))}
                  >
                    {(isActive || isHovered) && (
                      <circle
                        r={r + 5}
                        fill="none"
                        stroke={node.color}
                        strokeOpacity={0.35}
                        strokeWidth={3}
                      />
                    )}
                    <circle
                      r={r}
                      fill={node.color}
                      stroke="var(--bg-surface)"
                      strokeWidth={2}
                    />
                    {node.degree === 0 && (
                      <circle
                        r={r + 3}
                        fill="none"
                        stroke="var(--text-muted)"
                        strokeWidth={1}
                        strokeDasharray="2 2"
                      />
                    )}
                    <text
                      y={r + 14}
                      textAnchor="middle"
                      className="nk-graph-label"
                      data-strong={isActive || isHovered}
                    >
                      {node.title.length > 26 ? `${node.title.slice(0, 25)}…` : node.title}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        )}

        {/* Notebook Color Legend */}
        <div className="nk-graph-legend">
          {usedNotebooks.map((nb) => (
            <span key={nb} className="nk-graph-legend-item">
              <span
                className="nk-tint-dot"
                style={{ background: getNotebookColor(nb, notebooks) }}
              />
              <span>{nb}</span>
            </span>
          ))}
        </div>

        {/* Hovered Node Quick Preview */}
        {hoveredNote && (
          <div className="nk-graph-inspector-pill">
            <div className="nk-graph-insp-title">{hoveredNote.title || 'Untitled note'}</div>
            <div className="nk-graph-insp-meta">
              {hoveredNote.notebook}
              {hoveredNote.tags.length > 0 && ` · ${hoveredNote.tags.map((t) => `#${t}`).join(' ')}`}
            </div>
            <div className="nk-graph-insp-snippet">
              {extractSnippet(hoveredNote.markdown, 96) || 'Click node to open note'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Compact 1-Hop Local Graph Mini-Map (for right Context Panel)
// ---------------------------------------------------------------------------

export interface LocalGraphMiniProps {
  activeNote: NapkinNote;
  allNotes: readonly NapkinNote[];
  notebooks: readonly string[];
  onSelectNote: (noteId: string) => void;
  onExpandFullGraph: () => void;
}

export function LocalGraphMini({
  activeNote,
  allNotes,
  notebooks,
  onSelectNote,
  onExpandFullGraph,
}: LocalGraphMiniProps) {
  const { neighbors, edges } = useMemo(() => {
    const activeTitleLower = activeNote.title.trim().toLowerCase();
    const outgoingSet = new Set(extractWikilinks(activeNote.markdown).map((t) => t.toLowerCase()));
    const neighborList: { note: NapkinNote; kind: 'wikilink' | 'tag' }[] = [];
    const seen = new Set<string>();

    for (const other of allNotes) {
      if (other.id === activeNote.id) continue;
      const otherTitleLower = other.title.trim().toLowerCase();
      const linksOut = otherTitleLower.length > 0 && outgoingSet.has(otherTitleLower);
      const linksIn =
        activeTitleLower.length > 0 &&
        extractWikilinks(other.markdown).some((t) => t.toLowerCase() === activeTitleLower);
      if (linksOut || linksIn) {
        seen.add(other.id);
        neighborList.push({ note: other, kind: 'wikilink' });
      }
    }

    for (const other of allNotes) {
      if (other.id === activeNote.id || seen.has(other.id)) continue;
      if (other.tags.some((t) => activeNote.tags.includes(t))) {
        seen.add(other.id);
        neighborList.push({ note: other, kind: 'tag' });
      }
    }

    const capped = neighborList.slice(0, 8);
    const cx = 120;
    const cy = 76;
    const rx = 78;
    const ry = 44;
    const positioned = capped.map((item, idx) => {
      const angle = (idx / Math.max(1, capped.length)) * Math.PI * 2 - Math.PI / 2;
      return {
        ...item,
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
        color: getNotebookColor(item.note.notebook, notebooks),
      };
    });

    return {
      neighbors: positioned,
      edges: positioned.map((n) => ({
        id: n.note.id,
        x2: n.x,
        y2: n.y,
        kind: n.kind,
      })),
    };
  }, [activeNote, allNotes, notebooks]);

  const centerColor = getNotebookColor(activeNote.notebook, notebooks);

  return (
    <div className="nk-local-graph-card">
      <div className="nk-ctx-section-head">
        <span>Local Graph</span>
        <button
          type="button"
          className="br-btn br-btn-xs br-btn-ghost"
          onClick={onExpandFullGraph}
          title="Open Full Knowledge Graph"
        >
          <Maximize2 size={11} /> Full
        </button>
      </div>
      <svg className="nk-local-graph-svg" viewBox="0 0 240 152">
        {edges.map((e) => (
          <line
            key={e.id}
            x1={120}
            y1={76}
            x2={e.x2}
            y2={e.y2}
            stroke={e.kind === 'wikilink' ? 'var(--text-muted)' : 'var(--border-strong)'}
            strokeWidth={e.kind === 'wikilink' ? 1.5 : 1}
            strokeDasharray={e.kind === 'tag' ? '3 3' : undefined}
          />
        ))}

        {neighbors.map((n) => {
          const rawTitle = n.note.title.trim() || 'Untitled';
          const shortTitle =
            rawTitle.length > 15 ? `${rawTitle.slice(0, 14).trimEnd()}…` : rawTitle;
          const labelY = n.y < 68 ? -11 : 17;
          return (
            <g
              key={n.note.id}
              className="nk-graph-node"
              transform={`translate(${n.x.toFixed(1)}, ${n.y.toFixed(1)})`}
              onClick={() => onSelectNote(n.note.id)}
            >
              <circle r={6.5} fill={n.color} stroke="var(--bg-surface)" strokeWidth={1.5} />
              <text y={labelY} textAnchor="middle" className="nk-local-graph-label">
                {shortTitle}
              </text>
            </g>
          );
        })}

        {/* Center active note */}
        <g transform="translate(120, 76)">
          <circle r={12} fill={centerColor} fillOpacity={0.2} />
          <circle r={8} fill={centerColor} stroke="var(--bg-surface)" strokeWidth={2} />
        </g>
      </svg>
      {neighbors.length === 0 && (
        <div className="nk-ctx-empty">
          Type <code>[[</code> or add a <code>#tag</code> to connect this note.
        </div>
      )}
    </div>
  );
}
