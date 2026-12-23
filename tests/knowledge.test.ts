import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cardPreview } from '../src/lib/cardPreview';
import { knowledgeGraph, explorationTree } from '../src/lib/knowledgeGraph';
import { useExploreStore as store } from '../src/store/explore';

afterEach(() => store.getState().reset());

test('六类收藏提取可读摘要，兼容旧字段和损坏内容，保留数值零', () => {
  assert.equal(cardPreview('verdict', { title: '乔布斯', subtitle: '苹果联合创始人' }), '乔布斯 · 苹果联合创始人');
  assert.equal(cardPreview('verdict', { summary: '历史摘要' }), '历史摘要');
  assert.equal(cardPreview('timeline', { events: [{ year: 1976, title: '成立公司' }] }), '1976 成立公司');
  assert.equal(cardPreview('achievements', { items: [{ label: '销量', metric: 0 }] }), '销量 0');
  assert.equal(cardPreview('trends', { trends: [{ label: '增长', points: [{ x: 2020, y: 0 }] }] }), '增长 · 2020 · 0');
  assert.equal(cardPreview('darkside', { controversies: [{ title: '争议点' }] }), '争议点');
  assert.equal(cardPreview('gameplay', { dynamics: '各方关系' }), '各方关系');
  assert.equal(cardPreview('gameplay', { relations: '损坏' }), '');
  assert.equal(cardPreview('verdict', { unknown: { x: 1 } }), '');
});

test('图谱按深度和类型过滤，忽略悬空边，同一邻居的多条关系共用位置', () => {
  const nodes = ['a', 'b', 'c', 'd'].map(id => ({
    id, label: id, entityType: id === 'b' ? 'HUMAN' : 'ITEM', degree: 1, isRoot: id === 'a',
  }));
  const edges = [['a', 'b'], ['a', 'b'], ['b', 'c'], ['c', 'missing']].map(([source, target], i) => ({
    source, target, id: String(i), sourceCardType: 'gameplay', label: '相关',
  }));
  const first = knowledgeGraph(nodes, edges, '1', new Set(), null);
  assert.deepEqual(first.visibleNodes.map(n => n.id), ['a', 'b']);
  assert.equal(first.rfEdges.length, 2);
  const focused = knowledgeGraph(nodes, edges, '1', new Set(), 'b');
  assert.equal(focused.rfNodes.length, 3);
  assert.equal(new Set(focused.rfNodes.map(n => JSON.stringify(n.position))).size, 3);
  assert.equal(focused.selectedConnectedEdges.length, 3);
  const hidden = knowledgeGraph(nodes, edges, 'all', new Set(['HUMAN']), 'b');
  assert.equal(hidden.selectedNode, undefined);
  assert.equal(hidden.visibleEdges.length, 0);
  assert.equal(hidden.rfEdges.length, 0);
  assert.equal(hidden.rfNodes.length, 3);
});

test('探索图谱的入边、循环和孤立节点不会全部落在种子位置', () => {
  const nodes = ['a', 'b', 'c', 'd'].map((id, createdByStep) => ({ id, createdByStep }));
  const graph = explorationTree(nodes, [
    { fromNodeId: 'b', toNodeId: 'a' }, { fromNodeId: 'a', toNodeId: 'b' },
    { fromNodeId: 'c', toNodeId: 'b' },
  ]);
  assert.equal(graph.parentMap.get('b'), 'a');
  assert.equal(graph.parentMap.get('c'), 'b');
  assert.equal(new Set([...graph.positions.values()].map(p => JSON.stringify(p))).size, 4);
});

const headers = { 'Content-Type': 'text/event-stream; charset=utf-8' };
const session = { id: 'id', stepCount: 0 };
const seed = { id: 'seed', label: '苹果', createdByStep: 0 };
const graph = { success: true, session, nodes: [seed], edges: [], steps: [] };

test('探索追问增量并图后同步服务端步骤，保留选中节点、摘要和有效来源', async (t) => {
  const node = { id: 'new', label: '乔布斯', entityType: 'HUMAN' };
  const edge = { id: 'edge', fromId: 'new', toId: 'seed', relation: '创立' };
  const source = { title: '资料', url: 'https://example.org/' };
  const events = [
    { stage: 'extracting' }, { newNode: node }, { newNode: node }, { newEdge: edge },
    { stepSummary: '创立苹果', sources: [source, { title: '无效', url: 'about:blank' }] },
    { done: true, step: 1 },
  ];
  let requested = false;
  let beforeSync: [number, string, string] | undefined;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/ask')) {
      requested = true;
      return new Response(events.map(event => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''), { headers });
    }
    if (!requested) return Response.json(graph);
    const state = store.getState();
    beforeSync = [state.nodes.length, state.edges[0].fromNodeId, state.edges[0].toNodeId];
    return Response.json({
      ...graph, session: { ...session, stepCount: 1 }, nodes: [seed, { ...node, createdByStep: 1 }],
      edges: state.edges, steps: [{ stepIndex: 1 }],
    });
  });
  await store.getState().loadSession('id');
  store.getState().setSelectedNode('seed');
  await store.getState().askRelation('id', 'seed', '谁创立了苹果？');
  const state = store.getState();
  assert.deepEqual(beforeSync, [2, 'new', 'seed']);
  assert.equal(state.askLoading, false);
  assert.equal(state.selectedNodeId, 'seed');
  assert.equal(state.lastAnswerSummary, '创立苹果');
  assert.deepEqual(state.lastSources, [source]);
  assert.equal(state.currentSession?.stepCount, 1);
  state.setSelectedNode('new');
  state.setBacktrackStep(0);
  assert.equal(store.getState().selectedNodeId, null);
});

test('追问中断回滚局部变更，服务端错误可见，旧会话请求不能覆盖新会话', async (t) => {
  let resolvePrevious: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { resolvePrevious = resolve; });
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('previous')) return pending;
    if (!url.endsWith('/ask')) return Response.json(graph);
    return new Response('data: {"newNode":{"id":"partial"}}\n\ndata: {"error":true,"message":"资料不足"}\n\n', { headers });
  });
  const previous = store.getState().loadSession('previous');
  await store.getState().loadSession('id');
  resolvePrevious!(Response.json({ ...graph, session: { id: 'previous' } }));
  await previous;
  assert.equal(store.getState().currentSession?.id, 'id');
  await store.getState().askRelation('id', 'seed', '问题');
  const state = store.getState();
  assert.equal(state.askLoading, false);
  assert.equal(state.error, '资料不足');
  assert.deepEqual(state.nodes, [seed]);
});
