import type { Doc, Draft, LinkFact } from './types';

export const atlasKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

export interface AtlasNode {
  id: string;
  name: string;
  docs: Doc[];
  edges: AtlasEdge[];
}

export interface AtlasMention {
  doc: Doc;
  /** Index in the original document. Synthetic co-mentions cannot be edited as facts. */
  index: number;
}

export interface AtlasEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  inferred: boolean;
  co: boolean;
  mentions: AtlasMention[];
}

export interface AtlasGraph {
  nodes: Map<string, AtlasNode>;
  edges: AtlasEdge[];
}

export interface AtlasOptions {
  folder?: string;
  /** A prefix of the documents, in the order they were added. */
  count?: number;
  maxYear?: number;
  causal?: boolean;
  explicit?: boolean;
}

export function relationYear(fact: LinkFact): number | null {
  const match = fact.date?.match(/(?:^|\D)([12]\d{3})(?!\d)/);
  return match ? Number(match[1]) : null;
}

// 仅筛选资料中已有的因果表述。时序、共现和无向关联不能作为因果关系。
export function causalLabel(label: string) {
  if (/(无关|不导致|没有影响|并非|未引发|无法证明|不影响|无影响|未导致|未造成|不确定|没有导致|not\s+caus)/i.test(label)) return false;
  return /导致|引发|造成|带来|促成|推动|驱动|催生|引起|抑制|拉动|加速|阻碍|促进|影响|迫使|阻止|引致|削弱|提升|降低|减少|\b(causes?|trigger(s|ed)?|leads? to|affects?|influences?|drives?)\b/i.test(label);
}

function fallback(doc: Doc) {
  return doc.title.trim().slice(0, 255);
}

/** 从资料重新计算图谱，移动、删除和恢复资料不会留下失去来源的连线。 */
export function buildAtlas(docs: Doc[], opts: AtlasOptions = {}): AtlasGraph {
  const nodes = new Map<string, AtlasNode>();
  const edges = new Map<string, AtlasEdge>();
  const chronology = opts.maxYear != null;
  const ordered = docs.filter(d => opts.folder === undefined || d.folder === opts.folder)
    .sort((a,b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    .slice(0, opts.count);
  for (const doc of ordered) {
    const mentioned = new Set<string>();
    const connected = new Set<string>();
    function add(name: string) {
      const id = atlasKey(name);
      if (id && !mentioned.has(id)) {
        mentioned.add(id);
        let node = nodes.get(id);
        if (!node) {
          node = { id, name: name.trim(), docs: [], edges: [] };
          nodes.set(id, node);
        }
        node.docs.push(doc);
      }
      return id;
    }
    function link(from: string, to: string, label: string, index: number, inferred = false) {
      const co = index === -1;
      if (!from || !to || !label || from === to) return;
      if (co && from > to) [from, to] = [to, from];
      const id = JSON.stringify([from, to, atlasKey(label), co, inferred]);
      let edge = edges.get(id);
      if (!edge) {
        edge = { id, from, to, label, co, inferred, mentions: [] };
        edges.set(id, edge);
        nodes.get(from)!.edges.push(edge);
        nodes.get(to)!.edges.push(edge);
      }
      edge.mentions.push({ doc, index });
      connected.add(from);
      connected.add(to);
    }
    if (!chronology && !opts.causal) {
      doc.entities.forEach(add);
      if (!mentioned.size && !doc.relations.length) add(fallback(doc));
    }
    doc.relations.forEach((fact, index) => {
      if (opts.causal && !causalLabel(fact.relation)) return;
      if (opts.explicit && fact.inferred) return;
      const year = relationYear(fact);
      if (chronology && (year === null || year > opts.maxYear!)) return;
      link(add(fact.from), add(fact.to), fact.relation.trim(), index, !!fact.inferred);
    });
    // A star costs O(n) instead of implying a clique between all entities in the same document.
    if (!opts.explicit && !opts.causal && !chronology && mentioned.size > 1) {
      const anchor = connected.values().next().value || mentioned.values().next().value;
      for (const id of mentioned) if (!connected.has(id)) link(anchor, id, '同篇提及', -1);
    }
  }
  return { nodes, edges: Array.from(edges.values()) };
}

export const neighbor = (edge: AtlasEdge, id: string) => edge.from === id ? edge.to : edge.from;

export function atlasPath(graph: AtlasGraph, start: string, end: string, directed = false) {
  if (!graph.nodes.has(start) || !graph.nodes.has(end)) return null;
  const visited = new Map<string, AtlasEdge | null>([[start, null]]);
  const queue = [start];
  for (let i = 0; i < queue.length && !visited.has(end); i++) {
    const id = queue[i];
    for (const edge of graph.nodes.get(id)!.edges) {
      if (directed && (edge.co || edge.from !== id)) continue;
      const next = neighbor(edge, id);
      if (visited.has(next)) continue;
      visited.set(next, edge);
      queue.push(next);
    }
  }
  if (!visited.has(end)) return null;
  const edges: AtlasEdge[] = [];
  const ids = [end];
  for (let id = end; id !== start;) {
    const edge = visited.get(id)!;
    edges.push(edge);
    id = neighbor(edge, id);
    ids.push(id);
  }
  return { ids: ids.reverse(), edges: edges.reverse() };
}

export function localAtlas(graph: AtlasGraph, seed: string, depth = 1): AtlasGraph {
  if (!graph.nodes.has(seed)) return graph;
  const nodes = new Map([[seed, graph.nodes.get(seed)!]]);
  let frontier = [seed];
  for (let i = 0; i < depth; i++) {
    const next: string[] = [];
    for (const id of frontier) for (const edge of nodes.get(id)!.edges) {
      const dest = neighbor(edge, id);
      if (!nodes.has(dest)) {
        nodes.set(dest, graph.nodes.get(dest)!);
        next.push(dest);
      }
    }
    frontier = next;
  }
  return { nodes, edges: graph.edges.filter(e => nodes.has(e.from) && nodes.has(e.to)) };
}

// 一轮层次的 Louvain 局部移动。每次按模块度增益分配邻居社群，弱化推断与共现。
export function clusterAtlas(graph: AtlasGraph) {
  const group = new Map<string, string>();
  const degrees = new Map<string, number>();
  const volume = new Map<string, number>();
  const weight = (edge: AtlasEdge) => (edge.co ? 0.3 : edge.inferred ? 0.6 : 1) * Math.min(4, edge.mentions.length);
  let total = 0;
  for (const id of graph.nodes.keys()) {
    group.set(id, id);
    volume.set(id, 0);
    degrees.set(id, 0);
  }
  const visible = new Set(graph.edges);
  for (const edge of graph.edges) {
    const w = weight(edge);
    for (const id of [edge.from, edge.to]) {
      const d = degrees.get(id)! + w;
      degrees.set(id, d);
      volume.set(id, d);
      total += w;
    }
  }
  for (let pass = 0; pass < 8 && total > 0; pass++) {
    let changed = false;
    for (const [id, node] of graph.nodes) {
      const original = group.get(id)!;
      const size = degrees.get(id)!;
      if (!size) continue;
      const toward = new Map<string, number>();
      for (const e of node.edges) {
        if (!visible.has(e)) continue;
        const target = group.get(neighbor(e, id))!;
        toward.set(target, (toward.get(target) || 0) + weight(e));
      }
      volume.set(original, volume.get(original)! - size);
      const gain = (key: string) => (toward.get(key) || 0) - (volume.get(key)! * size) / total;
      let best = original;
      for (const key of toward.keys()) if (gain(key) > gain(best) + 1e-9) best = key;
      volume.set(best, volume.get(best)! + size);
      if (best !== original) {
        group.set(id, best);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const groups = new Map<string, AtlasNode[]>();
  for (const [id, key] of group) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(graph.nodes.get(id)!);
  }
  return [...groups.values()].map(g => g.sort((a,b) => degrees.get(b.id)! - degrees.get(a.id)!))
    .sort((a,b) => b.length - a.length);
}

/** 先做完整查询，再限制画面复杂度。搜索、最短路和导出始终使用未截断的数据。 */
export function atlasWindow(graph: AtlasGraph, preferred: string[] = [], edgeId?: string, max = 150) {
  const nodes = new Map<string, AtlasNode>();
  function put(id: string) {
    if (!graph.nodes.has(id) || nodes.size >= max) return;
    nodes.set(id, graph.nodes.get(id)!);
  }
  const selected = graph.edges.find(e => e.id === edgeId);
  if (selected) {
    put(selected.from);
    put(selected.to);
  }
  for (const id of preferred) put(id);
  for (const id of preferred) {
    if (nodes.size >= max) break;
    for (const e of graph.nodes.get(id)?.edges ?? []) put(neighbor(e, id));
  }
  const sorted = [...graph.nodes.values()].sort((a,b) => b.edges.length - a.edges.length || b.docs.length - a.docs.length);
  for (const n of sorted) put(n.id);
  const edges = graph.edges.filter(e => nodes.has(e.from) && nodes.has(e.to) && e !== selected);
  if (selected) edges.unshift(selected);
  return { nodes, edges: edges.slice(0, 3 * max) };
}

export function renameInAtlas(docs: Doc[], old: string, replacement: string) {
  const changes: {id: string; changes: Partial<Draft>}[] = [];
  const target = replacement.trim();
  const id = atlasKey(old);
  const renamed = (name: string) => atlasKey(name) === id ? target : name;
  let loops = 0;
  if (!id || !target || target.length > 255) return {changes, loops};
  for (const doc of docs) {
    const entities = doc.entities.length || doc.relations.length ? doc.entities : [fallback(doc)];
    if (!entities.some(e => atlasKey(e) === id) &&
      !doc.relations.some(f => atlasKey(f.from) === id || atlasKey(f.to) === id)) continue;
    const labels = new Map(entities.map(e => [atlasKey(renamed(e)), renamed(e)]));
    const relations = doc.relations.flatMap(fact => {
      const from = renamed(fact.from);
      const to = renamed(fact.to);
      if (atlasKey(from) === atlasKey(to) && (from !== fact.from || to !== fact.to)) {
        loops++;
        labels.set(atlasKey(target), target);
        return [];
      }
      return [{ ...fact, from, to }];
    });
    changes.push({id: doc.id, changes: { entities: [...labels.values()], relations }});
  }
  return { changes, loops };
}

export function serializeAtlas(graph: AtlasGraph) {
  const docs = new Map<string, Doc>();
  const nodes = Array.from(graph.nodes.values(), n => {
    for (const d of n.docs) docs.set(d.id, d);
    return {id: n.id, label: n.name, documents: n.docs.map(d => d.id)};
  });
  const edges = graph.edges.map(e => ({
    from: e.from, to: e.to, relation: e.label, inferred: e.inferred, coMention: e.co,
    evidence: e.mentions.map(({doc, index}) => ({ document: doc.id, ...doc.relations[index] })),
  }));
  return JSON.stringify({version: 1, nodes, edges,
    documents: Array.from(docs.values(), d => ({id: d.id, title: d.title, sources:d.sources, createdAt: d.createdAt}))}, null, 2);
}

export function aliasHints(graph: AtlasGraph) {
  const known = [
    ['马斯克', '埃隆马斯克', '伊隆马斯克', 'elonmusk'], ['乔布斯','史蒂夫乔布斯','stevejobs'],
    ['比特币','bitcoin','btc'], ['特斯拉','tesla'], ['英伟达','nvidia'], ['苹果公司','appleinc'],
    ['台积电','tsmc'], ['人工智能','ai','artificialintelligence'], ['微软','microsoft'],
  ];
  const byVariant = new Map(known.flatMap(names => names.map(n => [n, names[0]] as const)));
  const seen = new Map<string, AtlasNode>();
  const pairs: [AtlasNode, AtlasNode][] = [];
  for (const node of graph.nodes.values()) {
    const label = node.id.replace(/[\s·.\-_]/g, '');
    if (label.length < 2) continue;
    const key = byVariant.get(label) || label;
    if (seen.has(key)) pairs.push([node,seen.get(key)!]);
    else seen.set(key,node);
    if (pairs.length === 10) break;
  }
  return pairs;
}
