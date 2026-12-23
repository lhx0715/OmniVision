import { forceSimulation, forceCenter, forceCollide, forceLink, forceManyBody, forceX, forceY } from 'd3-force';
import type { AtlasEdge, AtlasGraph, AtlasNode } from './atlasModel';

export type AtlasMode = 'all' | 'local' | 'time' | 'cause' | 'path' | 'cluster';
export type Point = {x: number; y: number};
export type Dot = Point & {id: string; r: number; group: number; name: string};
export type Bounds = Point & {width: number; height: number};

export const palette = ['#65f3d5', '#75baff', '#ffbf82', '#b6a1ff', '#f895af', '#a5dc77', '#50d7fa'];

export function atlasBounds(positions: Map<string, Point>): Bounds {
  const points = [...positions.values()];
  if (!points.length) return {x: 0, y: 0, width: 100, height: 100};
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const x = Math.min(...xs) - 88;
  const y = Math.min(...ys) - 61;
  return {x, y, width: Math.max(...xs) + 88 - x, height: Math.max(...ys) + 78 - y};
}

export function atlasLayout(graph: AtlasGraph, mode: AtlasMode, groups: AtlasNode[][], seed: string, ratio: number) {
  const positions = new Map<string, Dot>();
  if (!graph.nodes.size) return positions;
  const colors = new Map<string, number>();
  groups.forEach((members,i) => members.forEach(n => colors.set(n.id, i)));
  const count = graph.nodes.size;
  const nodes: Dot[] = [...graph.nodes.values()].map(n => ({
    id: n.id, name: n.name,
    r: Math.min(23, 6 + Math.sqrt(n.edges.length) * 3 + Math.log2(n.docs.length + 1) * 1.8),
    group: colors.get(n.id) ?? 0, x: 0, y: 0,
  }));
  const wide = ratio >= 1;
  const axis = (x: number, y: number) => wide ? {x,y} : {x:y, y:x};
  const columns = Math.min(wide ? 5 : 4, Math.ceil(Math.sqrt(count * (wide ? 2.8 : 1.15))));
  const spread = Math.min(1.65, Math.max(0.67, Math.sqrt(ratio)));
  nodes.forEach((n,i) => {
    if (mode === 'path') {
      const row = Math.floor(i / columns);
      const column = row % 2 ? columns - 1 - (i % columns) : i % columns;
      Object.assign(n, axis(column * (wide ? 185 : 132), row * 165));
    } else {
      // Deterministic phyllotaxis gives a reproducible starting point after a re-render.
      const angle = i * 2.3999632;
      const radius = 58 * Math.sqrt(i);
      n.x = Math.cos(angle) * radius * spread;
      n.y = Math.sin(angle) * radius / spread;
    }
    positions.set(n.id, n);
  });
  if (mode === 'path' || count < 2) return positions;

  // Only the bounded display subgraph is simulated. Fit the stable result before showing it.
  const grouped = mode === 'cluster';
  const links = graph.edges.map(e => ({
    source: positions.get(e.from)!, target: positions.get(e.to)!, co: e.co,
  }));
  const span = Math.max(255, Math.sqrt(count) * 73);
  const centers = groups.map((_, i) => {
    const angle = i * Math.PI * 2 / Math.min(8, Math.max(1, groups.length)) + Math.floor(i / 8);
    const radius = groups.length === 1 ? 0 : span * (1 + Math.floor(i / 8) / 1.6);
    return { x: Math.cos(angle) * radius * spread, y: Math.sin(angle) * radius / spread };
  });
  const center = (n: Dot) => centers[n.group] ?? {x:0, y:0};
  const force = forceSimulation(nodes).stop()
    .force('links', forceLink<Dot,typeof links[number]>(links)
      .distance(link => link.co ? 165 : 194)
      .strength(link => grouped && link.source.group !== link.target.group ? 0.012 : 0.55))
    .force('charge', forceManyBody<Dot>().strength(-1480).distanceMax(500))
    .force('bounds', forceCollide<Dot>(n => n.r + 49).iterations(2))
    .force('center', forceCenter())
    .force('horizontal', forceX<Dot>(n => grouped ? center(n).x : 0).strength(grouped ? 0.32 : 0.08 / spread ** 2))
    .force('vertical', forceY<Dot>(n => grouped ? center(n).y : 0).strength(grouped ? 0.32 : 0.08 * spread ** 2));
  if (mode === 'local' && positions.has(seed)) {
    Object.assign(positions.get(seed)!, {fx: 0, fy: 0});
  }
  force.tick(count > 70 ? 68 : 112);
  return positions;
}

export function edgeTracks(edges: AtlasEdge[], positions: Map<string, Dot>) {
  const pair = (e: AtlasEdge) => JSON.stringify([e.from,e.to].sort());
  const lanes = new Map<string, number>();
  const taken = new Map<string, number>();
  for (const e of edges) lanes.set(pair(e), (lanes.get(pair(e)) ?? 0) + 1);
  return edges.map(edge => {
    const a = positions.get(edge.from)!;
    const b = positions.get(edge.to)!;
    const key = pair(edge);
    const i = taken.get(key) ?? 0;
    taken.set(key, i + 1);
    const n = lanes.get(key)!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const offset = (n === 1 ? Math.min(20, len / 10) : (i - (n - 1) / 2) * Math.min(56, 230 / n)) * (edge.from < edge.to ? 1 : -1);
    const mx = (a.x + b.x) / 2 - (dy / len) * offset;
    const my = (a.y + b.y) / 2 + (dx / len) * offset;
    const stop = (v: Dot) => {
      const dist = Math.max(1, Math.hypot(mx - v.x, my - v.y));
      const ratio = (v.r + 6) / dist;
      return (v.x + (mx - v.x) * ratio) + ' ' + (v.y + (my - v.y) * ratio);
    };
    return {
      edge, x: (a.x + b.x + 2 * mx) / 4, y: (a.y + b.y + 2 * my) / 4,
      d: 'M ' + stop(a) + ' Q ' + mx + ' ' + my + ' ' + stop(b),
    };
  });
}

export function downloadAtlas(data: string, ext: 'svg' | 'json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], {type: ext === 'svg' ? 'image/svg+xml;charset=utf-8' : 'application/json;charset=utf-8'}));
  a.download = 'OmniVision-图谱-' + new Date().toISOString().slice(0,10) + '.' + ext;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
