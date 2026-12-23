import type { Node, Edge } from 'reactflow';

interface Vertex {
  id: string;
  entityType: string | null;
  label: string;
  degree: number;
  isRoot: boolean;
}

interface Relation {
  id: string;
  source: string;
  target: string;
  label: string;
  sourceCardType: string | null;
}

export interface GraphNodeData extends Omit<Vertex, 'id'> {
  isFocused: boolean;
  isNeighbor: boolean;
  dim: boolean;
  showLabel: boolean;
}

export const ENTITY_COLORS: Record<string, string> = {
  HUMAN: '#10b981',
  EVENT: '#06b6d4',
  ITEM: '#f59e0b',
  null: '#71717a',
};

export const ENTITY_LABELS: Record<string, string> = {
  HUMAN: '人物',
  EVENT: '事件',
  ITEM: '事物',
  null: '未分类',
};

export const RELATION_COLORS: Record<string, string> = {
  gameplay: '#8b5cf6', darkside: '#f43f5e', timeline: '#06b6d4', llm: '#f59e0b',
};

/** 同一对节点间可有多条关系，布局和搜索只计算一次邻居。 */
function neighborsOf(nodes: Vertex[], edges: Relation[]) {
  const adjacent = new Map(nodes.map(n => [n.id, new Set<string>()]));
  for (const { source, target } of edges) {
    if (source === target || !adjacent.has(source) || !adjacent.has(target)) continue;
    adjacent.get(source)!.add(target);
    adjacent.get(target)!.add(source);
  }
  return adjacent;
}

function ringPosition(index: number, count: number, radius: number) {
  // 两个外围节点避免与中心三点共线，防止关系线穿过中心标签。
  const angle = (index / (count === 2 ? 3 : count)) * 2 * Math.PI - Math.PI / 2;
  return { x: 400 + Math.cos(angle) * radius, y: 300 + Math.sin(angle) * radius };
}

/** 知识库和文件夹共用的可见子图。节点、连线及计数使用同一组过滤条件。 */
export function knowledgeGraph<V extends Vertex, R extends Relation>(
  nodes: V[], edges: R[], depth: '1' | '2' | 'all', hiddenTypes: Set<string>, focus: string | null,
) {
  const adjacent = neighborsOf(nodes, edges);
  const roots = nodes.filter(n => n.isRoot);
  let frontier = (roots.length ? roots : nodes.slice(0, 1)).map(n => n.id);
  const reachable = new Set(frontier);
  if (depth !== 'all') {
    for (let step = 0; step < Number(depth); step++) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const other of adjacent.get(id)!) {
          if (reachable.has(other)) continue;
          reachable.add(other);
          next.push(other);
        }
      }
      frontier = next;
    }
  }

  const selectedNode = nodes.find(n => n.id === focus && !hiddenTypes.has(n.entityType || 'null'));
  const neighbors = selectedNode ? adjacent.get(selectedNode.id)! : new Set<string>();
  if (selectedNode) reachable.add(selectedNode.id);
  for (const id of neighbors) reachable.add(id);
  const visibleNodes = nodes.filter(n =>
    (depth === 'all' || reachable.has(n.id)) && !hiddenTypes.has(n.entityType || 'null'));
  const ids = new Set(visibleNodes.map(n => n.id));
  const visibleEdges = edges.filter(e => ids.has(e.source) && ids.has(e.target));
  const selectedConnectedEdges = selectedNode
    ? visibleEdges.filter(e => e.source === focus || e.target === focus) : [];
  const visibleStats: Record<string, number> = {};
  for (const node of visibleNodes) {
    const key = node.entityType || 'null';
    visibleStats[key] = (visibleStats[key] || 0) + 1;
  }

  const sorted = [...visibleNodes].sort((a, b) => Number(b.isRoot) - Number(a.isRoot) || b.degree - a.degree);
  const center = selectedNode || sorted[0];
  const count = sorted.filter(n => neighbors.has(n.id)).length;
  const radius = Math.max(165, count * 14);
  let neighborIndex = 0;
  let outerIndex = 0;
  const rfNodes: Node<GraphNodeData>[] = sorted.map(node => {
    const { id, label, degree, entityType, isRoot } = node;
    const isFocused = id === selectedNode?.id;
    const isNeighbor = neighbors.has(id);
    let position = { x: 400, y: 300 };
    if (isNeighbor) {
      position = ringPosition(neighborIndex++, count, radius);
    } else if (node !== center) {
      const ring = Math.floor(outerIndex / 10);
      const start = selectedNode ? radius + 120 : 150;
      const remaining = sorted.length - count - 1 - ring * 10;
      position = ringPosition(outerIndex++ % 10, Math.min(10, remaining), start + ring * 100);
    }
    return {
      id, position, type: 'entity', ariaLabel: label,
      data: { label, entityType, degree, isRoot, isFocused, isNeighbor, showLabel: sorted.length < 30, dim: !!selectedNode && !isFocused && !isNeighbor },
    };
  });
  const rfEdges: Edge[] = (selectedNode ? selectedConnectedEdges : visibleEdges).map(e => ({
    id: e.id, source: e.source, target: e.target,
    label: selectedNode ? e.label : undefined,
    type: 'floating',
    style: { stroke: RELATION_COLORS[e.sourceCardType || ''] || '#71717a', strokeWidth: selectedNode ? 1.5 : 1, opacity: selectedNode ? 1 : 0.45 },
  }));

  return { visibleNodes, visibleEdges, visibleStats, selectedNode, selectedConnectedEdges, rfNodes, rfEdges };
}

/** 布局以与种子的跳数分层。边仍按原方向显示，入边或孤立节点也有独立位置。 */
export function explorationTree(
  nodes: { id: string; createdByStep: number }[],
  edges: { fromNodeId: string; toNodeId: string }[],
) {
  const parentMap = new Map<string, string>();
  const siblingGroups = new Map<string, Set<string>>();
  const positions = new Map<string, { x: number; y: number }>();
  const adjacent = new Map(nodes.map(n => [n.id, new Set<string>()]));
  for (const { fromNodeId, toNodeId } of edges) {
    if (!adjacent.has(fromNodeId) || !adjacent.has(toNodeId)) continue;
    adjacent.get(fromNodeId)!.add(toNodeId);
    adjacent.get(toNodeId)!.add(fromNodeId);
  }

  const seed = nodes.find(n => n.createdByStep === 0) ?? nodes[0];
  if (seed) {
    positions.set(seed.id, { x: 400, y: 300 });
    const visited = new Set([seed.id]);
    let frontier = [seed.id];
    let radius = 50;
    while (frontier.length) {
      const next: string[] = [];
      for (const parent of frontier) {
        for (const child of adjacent.get(parent)!) {
          if (visited.has(child)) continue;
          visited.add(child);
          parentMap.set(child, parent);
          if (!siblingGroups.has(parent)) siblingGroups.set(parent, new Set());
          siblingGroups.get(parent)!.add(child);
          next.push(child);
        }
      }
      if (!next.length) break;
      radius = Math.max(radius + 135, next.length * 16);
      next.forEach((id, i) => positions.set(id, ringPosition(i, next.length, radius)));
      frontier = next;
    }
    const isolated = nodes.filter(n => !visited.has(n.id));
    radius = Math.max(radius + 135, isolated.length * 16);
    isolated.forEach((n, i) => positions.set(n.id, ringPosition(i, isolated.length, radius)));
  }
  return { parentMap, siblingGroups, positions };
}
