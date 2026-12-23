import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import ReactFlow, {
  type NodeMouseHandler,
  Background, Controls, MiniMap,
} from 'reactflow';
import {
  ArrowLeft, Network, Loader2, ShieldAlert,
  Circle, Share2, Users, Zap, Search,
  Layers, Eye, EyeOff, ShieldBan, X,
} from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { accountJson, accountError } from '@/lib/accountApi';
import { ENTITY_COLORS, ENTITY_LABELS, RELATION_COLORS, knowledgeGraph } from '@/lib/knowledgeGraph';
import { FloatingEdge, EntityNode, GraphViewport } from '@/components/KnowledgeGraphElements';
import { cn } from '@/lib/utils';
import NodeDetailDialog from '@/components/NodeDetailDialog';
import UserMenu from '@/components/UserMenu';
import GraphEvidence from '@/components/GraphEvidence';
import 'reactflow/dist/style.css';

// ===== 类型 =====

interface GraphNode {
  cardIds?: string[];
  id: string;
  label: string;
  entityType: string | null;
  sourceQuery: string | null;
  degree: number;
  isRoot: boolean;
  createdAt: string;
}

interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  sourceCardType: string | null;
  sourceQuery: string | null;
}

type DepthMode = '1' | '2' | 'all';

const nodeTypes = { entity: EntityNode };
const edgeTypes = { floating: FloatingEdge };

// ===== 主组件 =====

export default function Graph() {
  const navigate = useNavigate();
  const authUser = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);

  const [allNodes, setAllNodes] = useState<GraphNode[]>([]);
  const [allEdges, setAllEdges] = useState<GraphEdge[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [depth, setDepth] = useState<DepthMode>('1');
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(new Set());
  const [detailOpen, setDetailOpen] = useState(false);

  // 搜索框状态
  const [searchQuery, setSearchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);

  const [revision, setRevision] = useState(0);
  const loadGraph = () => setRevision(r => r + 1);
  useEffect(() => {
    if (!authUser) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setLoadError(null);
    setFocusedNodeId(null);
    const load = async () => {
      const data = await accountJson<{ nodes: GraphNode[]; edges: GraphEdge[] }>('/api/graph', { signal });
      if (signal.aborted) return;
      setAllNodes(data.nodes);
      setAllEdges(data.edges);
    };
    load().catch(error => {
      if (signal.aborted) return;
      setAllNodes([]);
      setAllEdges([]);
      setLoadError(accountError(error));
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [authUser, revision]);

  const { visibleNodes, visibleEdges, visibleStats, selectedNode, selectedConnectedEdges, rfNodes, rfEdges } =
    useMemo(() => knowledgeGraph(allNodes, allEdges, depth, hiddenTypes, focusedNodeId),
      [allNodes, allEdges, depth, hiddenTypes, focusedNodeId]);

  const onNodeClick: NodeMouseHandler = useCallback((_, node) => {
    setFocusedNodeId((prev) => (prev === node.id ? null : node.id));
  }, []);

  // ===== 点击画布空白：退出聚焦 =====
  const onPaneClick = useCallback(() => {
    setFocusedNodeId(null);
  }, []);

  // ===== ESC：退出聚焦 =====
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !detailOpen) setFocusedNodeId(null);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [detailOpen]);

  // ===== 切换深度时退出聚焦 =====
  const handleDepthChange = useCallback((d: DepthMode) => {
    setDepth(d);
    setFocusedNodeId(null);
  }, []);

  // ===== 切换实体类型筛选 =====
  const toggleType = useCallback((type: string) => {
    setFocusedNodeId(null);
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }, []);

  // ===== 实体类型列表 =====
  const entityTypes = useMemo(() => {
    const types = new Set<string>();
    for (const n of allNodes) types.add(n.entityType || 'null');
    return Array.from(types);
  }, [allNodes]);

  // ===== 搜索：模糊匹配节点 label，前缀优先 + 关联度排序 =====
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return allNodes
      .filter((n) => !hiddenTypes.has(n.entityType || 'null') && n.label.toLowerCase().includes(q))
      .sort((a, b) => {
        const aLabel = a.label.toLowerCase();
        const bLabel = b.label.toLowerCase();
        const aStarts = aLabel.startsWith(q) ? 0 : 1;
        const bStarts = bLabel.startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return b.degree - a.degree;
      })
      .slice(0, 8);
  }, [searchQuery, allNodes, hiddenTypes]);

  // 输入变化时重置高亮项
  useEffect(() => {
    setActiveSuggestionIdx(0);
  }, [searchQuery]);

  // ===== 选中节点：触发聚焦，进入"小知识图谱"视图 =====
  const selectNode = useCallback((nodeId: string) => {
    setFocusedNodeId(nodeId);
    setSearchQuery('');
    setShowSuggestions(false);
  }, []);

  // ===== 搜索框键盘交互 =====
  const onSearchKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => Math.max(0, Math.min(prev + 1, searchResults.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = searchResults[activeSuggestionIdx];
      if (target) selectNode(target.id);
    } else if (e.key === 'Escape') {
      setShowSuggestions(false);
      (e.target as HTMLInputElement).blur();
    }
  }, [searchResults, activeSuggestionIdx, selectNode]);

  // ===== 聚焦卡片：点击邻居项切换聚焦（沿关系链游走）=====
  const focusNeighbor = useCallback((neighborId: string) => {
    setFocusedNodeId(neighborId);
  }, []);

  // ===== 未登录 =====
  if (!authLoading && !authUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <div className="text-center space-y-4">
          <ShieldAlert className="h-12 w-12 text-violet-400/60 mx-auto" />
          <p className="text-zinc-400 font-mono text-sm tracking-wider">请先登录以查看知识图谱</p>
          <button
            onClick={() => navigate('/')}
            className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-4 py-2 text-sm text-violet-300 hover:bg-violet-500/20 transition-colors font-mono tracking-wider"
          >
            返回首页
          </button>
        </div>
      </div>
    );
  }

  if (authLoading || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <div className="text-center space-y-3">
          <Loader2 className="h-6 w-6 text-violet-400 animate-spin mx-auto" />
          <p className="text-xs font-mono text-zinc-600 tracking-wider">构建认知网络...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-gradient-to-tr from-zinc-950 via-neutral-950 to-zinc-900 text-zinc-200">
      {/* 顶部辉光 */}
      <div className="pointer-events-none fixed top-0 left-1/2 -translate-x-1/2 h-[300px] w-[600px] rounded-full bg-violet-500/[0.04] blur-[120px]" />

      {/* Header */}
      <header className="relative z-10 flex flex-wrap items-center gap-2 justify-between px-4 sm:px-6 py-4 border-b border-white/[0.03]">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/library')}
            className="flex items-center gap-1.5 text-xs font-mono text-zinc-500 hover:text-violet-300 transition-colors tracking-wider"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            知识库
          </button>
          <div className="h-4 w-px bg-white/10" />
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-violet-400" />
            <h1 className="font-mono text-sm tracking-[0.25em] text-zinc-200 uppercase">知识图谱</h1>
          </div>
        </div>

        {/* 统计 + 用户入口 */}
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-4 text-[11px] font-mono text-zinc-400 tracking-wider uppercase">
            <span className="flex items-center gap-1">
              <Circle className="h-2 w-2 text-emerald-400" />
              {visibleNodes.length} / {allNodes.length} 节点
            </span>
            <span className="flex items-center gap-1">
              <Share2 className="h-2.5 w-2.5 text-violet-400" />
              {visibleEdges.length} 关系
            </span>
          </div>
          <UserMenu />
        </div>
      </header>

      {/* 图谱区 */}
      <main className="relative z-10 min-h-0 flex-1">
        {allNodes.length === 0 ? (
          // 空状态 / 拦截提示
          <div className="flex flex-col items-center justify-center h-full text-center px-6">
            {loadError ? (
              <>
                <ShieldBan className="h-16 w-16 text-rose-500/40 mb-4" />
                <p className="font-mono text-sm text-rose-400/70 tracking-wider mb-1">暂时无法加载图谱</p>
                <p className="text-xs text-zinc-600 max-w-xs">{loadError}</p>
                <button
                  onClick={loadGraph}
                  className="mt-4 rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-1.5 text-xs text-violet-300 hover:bg-violet-500/20 transition-colors font-mono"
                >
                  重试
                </button>
              </>
            ) : (
              <>
                <Network className="h-16 w-16 text-zinc-700 mb-4" />
                <p className="font-mono text-sm text-zinc-500 tracking-wider mb-1">图谱尚未生成</p>
                <p className="text-xs text-zinc-600 max-w-xs">
                  收藏包含博弈关系（gameplay）的卡片后，图谱将自动从卡片中提取实体与关系
                </p>
                <button
                  onClick={() => navigate('/')}
                  className="mt-4 rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-1.5 text-xs text-violet-300 hover:bg-violet-500/20 transition-colors font-mono"
                >
                  去搜索
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="relative h-full" ref={containerRef}>
            <ReactFlow
              nodesDraggable={false}
              nodesConnectable={false}
              nodes={rfNodes}
              edges={rfEdges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodeClick={onNodeClick}
              onPaneClick={onPaneClick}
              fitView
              fitViewOptions={{ padding: 0.45, maxZoom: 1.55 }}
              minZoom={0.2}
              maxZoom={2}
              proOptions={{ hideAttribution: true }}
            >
              <GraphViewport focus={focusedNodeId} nodes={rfNodes} />
              <Background color="#27272a" gap={20} size={1} />
              <Controls
                className="!left-auto !right-0 !bg-zinc-950/90 !border-white/20 [&_svg]:!fill-zinc-200 [&_button]:!bg-zinc-900/80 [&_button]:!border-white/20 [&_button]:!text-white [&_button]:!hover:bg-zinc-800/80 [&_button]:!hover:text-violet-300"
              />
              <MiniMap
                className="!hidden lg:!block !right-12 !bg-zinc-950/80 !border-white/10"
                nodeColor={(n) => ENTITY_COLORS[n.data?.entityType || 'null'] || '#52525b'}
                maskColor="rgba(0,0,0,0.7)"
              />
            </ReactFlow>

            {/* ===== 聚焦关系卡片（左上，聚焦时滑入）===== */}
            {selectedNode && (
              <div className="absolute bottom-4 left-4 z-30 w-[calc(100%-5rem)] max-w-sm max-h-[35%] overflow-y-auto lg:bottom-auto lg:top-4 lg:w-64 lg:max-h-[55%] rounded-xl border border-violet-500/25 bg-zinc-950/95 backdrop-blur-xl p-4 shadow-[0_0_40px_rgba(139,92,246,0.12)] animate-auth-dialog-in">
                <div className="flex items-start justify-between mb-3">
                  <div className="min-w-0">
                    <h3 className="text-sm text-zinc-100 font-medium truncate">{selectedNode.label}</h3>
                    <span className="text-[9px] font-mono text-zinc-600 tracking-wider uppercase">
                      {ENTITY_LABELS[selectedNode.entityType || 'null']}
                      {selectedNode.isRoot && ' · 核心节点'}
                    </span>
                  </div>
                  <button
                    onClick={() => setFocusedNodeId(null)}
                    aria-label="取消聚焦" className="text-zinc-400 hover:text-zinc-200 transition-colors shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-3 mb-3 text-[10px] font-mono text-zinc-500">
                  <span className="flex items-center gap-1">
                    <Users className="h-3 w-3" />
                    关联度 {selectedNode.degree}
                  </span>
                  {selectedNode.sourceQuery && (
                    <span className="flex items-center gap-1 truncate">
                      <Zap className="h-3 w-3" />
                      <span className="truncate">{selectedNode.sourceQuery}</span>
                    </span>
                  )}
                </div>

                <GraphEvidence key={selectedNode.id} ids={selectedNode.cardIds}/>
                {selectedConnectedEdges.length > 0 ? (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <p className="text-[9px] font-mono text-zinc-600 tracking-wider uppercase mb-1.5">
                      关联关系 ({selectedConnectedEdges.length})
                    </p>
                    <div className="space-y-1 max-h-60 overflow-y-auto">
                      {selectedConnectedEdges.map((e) => {
                        const isSource = e.source === selectedNode.id;
                        const otherId = isSource ? e.target : e.source;
                        const otherNode = allNodes.find((n) => n.id === otherId);
                        const edgeColor = RELATION_COLORS[e.sourceCardType || ''] || '#52525b';
                        return (
                          <button
                            key={e.id}
                            onClick={() => otherNode && focusNeighbor(otherNode.id)}
                            className="w-full flex items-center gap-1.5 text-[10px] text-zinc-400 rounded px-1 py-1 hover:bg-white/5 transition-colors text-left"
                          >
                            {isSource && <span className="text-zinc-600">→</span>}
                            <span className={cn('truncate', isSource ? 'text-zinc-400' : 'text-zinc-200')}>
                              {otherNode?.label || '?'}
                            </span>
                            <span
                              className="font-mono shrink-0 ml-auto px-1.5 py-0.5 rounded"
                              style={{ color: edgeColor, backgroundColor: `${edgeColor}15` }}
                            >
                              {e.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-[9px] font-mono text-zinc-700 tracking-wider">
                      点击关系项可沿链聚焦 →
                    </p>
                  </div>
                ) : (
                  <p className="text-[10px] text-zinc-600 pt-2 border-t border-white/[0.06]">
                    暂无关联关系
                  </p>
                )}

                {/* 深度情报检索按钮 */}
                <button
                  onClick={() => setDetailOpen(true)}
                  className="mt-3 w-full flex items-center justify-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-[11px] font-mono text-cyan-300 hover:bg-cyan-500/20 hover:border-cyan-500/50 transition-all tracking-wider"
                >
                  <Search className="h-3 w-3" />
                  深度情报检索
                </button>

                {/* 以此为起点探索（PRD-02 FR-09：从收藏图谱导入种子）*/}
                <button
                  onClick={() => {
                    const params = new URLSearchParams({
                      seedLabel: selectedNode.label,
                      from: 'graph_node',
                    });
                    if (selectedNode.entityType) params.set('seedType', selectedNode.entityType);
                    navigate(`/explore?${params.toString()}`);
                  }}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-[11px] font-mono text-violet-300 hover:bg-violet-500/20 hover:border-violet-500/50 hover:shadow-[0_0_16px_rgba(139,92,246,0.25)] transition-all tracking-wider"
                >
                  <Network className="h-3 w-3" />
                  以此为起点探索
                </button>
              </div>
            )}

            {/* ===== 顶部工具栏：节点搜索 + 深度滑块 ===== */}
            <div className="absolute top-3 left-1/2 w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 z-30 flex items-center gap-2">
              {/* 搜索框 */}
              <div className="relative min-w-0 flex-1">
                <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-zinc-950/80 backdrop-blur-sm px-3 py-1.5 w-full focus-within:border-violet-500/40 focus-within:shadow-[0_0_20px_rgba(139,92,246,0.15)] transition-all">
                  <Search className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                    onKeyDown={onSearchKeyDown}
                    aria-label="搜索图谱节点" placeholder="搜索节点…"
                    className="min-w-0 bg-transparent text-xs text-zinc-200 placeholder:text-zinc-400 font-mono outline-none w-full tracking-wider"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => {
                        setSearchQuery('');
                        setShowSuggestions(false);
                      }}
                      className="text-zinc-600 hover:text-zinc-300 shrink-0"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                {/* 建议下拉列表 */}
                {showSuggestions && searchQuery.trim() && (
                  <div className="absolute top-full left-0 right-0 mt-1 rounded-lg border border-white/10 bg-zinc-950/95 backdrop-blur-xl shadow-2xl overflow-hidden animate-auth-dialog-in">
                    {searchResults.length > 0 ? (
                      <div className="py-1 max-h-72 overflow-y-auto">
                        {searchResults.map((n, idx) => {
                          const color = ENTITY_COLORS[n.entityType || 'null'] || ENTITY_COLORS.null;
                          const isActive = idx === activeSuggestionIdx;
                          return (
                            <button
                              key={n.id}
                              onClick={() => selectNode(n.id)}
                              onMouseEnter={() => setActiveSuggestionIdx(idx)}
                              className={cn(
                                'w-full flex items-center gap-2 px-3 py-2 text-left transition-colors',
                                isActive ? 'bg-violet-500/15' : 'hover:bg-white/5',
                              )}
                            >
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }}
                              />
                              <span className="text-xs text-zinc-200 font-medium truncate flex-1">
                                {n.label}
                              </span>
                              <span className="text-[9px] font-mono text-zinc-600 shrink-0">
                                {ENTITY_LABELS[n.entityType || 'null']}
                              </span>
                              <span
                                className="text-[9px] font-mono shrink-0 px-1.5 py-0.5 rounded"
                                style={{ color: color, backgroundColor: `${color}12` }}
                              >
                                ·{n.degree}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="px-3 py-3 text-center">
                        <p className="text-[10px] font-mono text-zinc-600 tracking-wider">
                          未找到匹配的实体节点
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 深度滑块 */}
              <div className="flex shrink-0 whitespace-nowrap items-center gap-1 rounded-lg border border-white/10 bg-zinc-950/80 backdrop-blur-sm px-2 py-1.5">
                <Layers className="h-3 w-3 text-violet-400 mr-1" />
                {(['1', '2', 'all'] as DepthMode[]).map((d) => (
                  <button
                    key={d}
                    onClick={() => handleDepthChange(d)}
                    className={cn(
                      'rounded px-2 py-0.5 text-[10px] font-mono tracking-wider transition-colors',
                      depth === d
                        ? 'bg-violet-500/30 text-violet-200'
                        : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/5',
                    )}
                  >
                    {d === 'all' ? '全图' : `${d}度`}
                  </button>
                ))}
              </div>
            </div>

            {/* ===== 右侧面板：全局分类汇总 ===== */}
            <div className="absolute top-14 left-3 right-3 z-20 flex flex-wrap items-center justify-center gap-2 lg:hidden">
              {entityTypes.map(type => (
                <button type="button" key={type} aria-pressed={!hiddenTypes.has(type)}
                  onClick={() => toggleType(type)}
                  className={cn('rounded-lg border border-white/15 bg-zinc-950/90 px-3 py-1.5 text-xs',
                    hiddenTypes.has(type) ? 'line-through text-zinc-400' : 'text-zinc-100')}>
                  {ENTITY_LABELS[type]} · {visibleStats[type] || 0}
                </button>
              ))}
            </div>
            <div className="absolute hidden xl:block top-4 right-4 z-20 w-72 rounded-xl border border-white/10 bg-zinc-950/95 backdrop-blur-xl p-4 shadow-xl">
              <div className="flex items-center gap-2 mb-3">
                <Layers className="h-3.5 w-3.5 text-violet-400" />
                <h3 className="text-[11px] font-mono text-zinc-300 tracking-wider uppercase">
                  分类汇总
                </h3>
              </div>

              {Object.keys(visibleStats).length > 0 ? (
                <div className="space-y-2">
                  {entityTypes.map((type) => {
                    const count = visibleStats[type] || 0;
                    const color = ENTITY_COLORS[type] || ENTITY_COLORS.null;
                    const total = allNodes.filter((n) => (n.entityType || 'null') === type).length;
                    return (
                      <div key={type} className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-[11px] text-zinc-300">{ENTITY_LABELS[type]}</span>
                        <span className="ml-auto text-[10px] font-mono text-zinc-500">
                          {count}
                          {count !== total && <span className="text-zinc-700"> / {total}</span>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[10px] text-zinc-600">当前视图无可见节点</p>
              )}

              <div className="pt-3 mt-3 border-t border-white/[0.06]">
                <p className="text-[9px] font-mono text-zinc-700 tracking-wider leading-relaxed">
                  当前: {depth === 'all' ? '全图模式' : `${depth}度关联`}
                  <br />
                  点击节点聚焦其关联网络
                </p>
              </div>
            </div>

            {/* ===== 图例 + 筛选器（左下角）===== */}
            <div className="absolute hidden lg:block bottom-4 left-4 z-20 rounded-lg border border-white/10 bg-zinc-950/80 backdrop-blur-sm p-3 space-y-2 min-w-[140px]">
              <p className="text-[9px] font-mono text-zinc-600 tracking-widest uppercase mb-1">
                实体类型筛选
              </p>
              {entityTypes.map((type) => {
                const isHidden = hiddenTypes.has(type);
                const color = ENTITY_COLORS[type] || ENTITY_COLORS.null;
                return (
                  <label
                    key={type}
                    className="flex items-center gap-2 text-[10px] text-zinc-400 cursor-pointer hover:text-zinc-200 transition-colors"
                  >
                    <button
                      onClick={() => toggleType(type)}
                      className="shrink-0"
                    >
                      {isHidden ? (
                        <EyeOff className="h-3 w-3 text-zinc-600" />
                      ) : (
                        <Eye className="h-3 w-3" style={{ color }} />
                      )}
                    </button>
                    <span className={cn(isHidden && 'text-zinc-600 line-through')}>
                      {ENTITY_LABELS[type]}
                    </span>
                    <span className="ml-auto font-mono text-zinc-600">
                      {allNodes.filter((n) => (n.entityType || 'null') === type).length}
                    </span>
                  </label>
                );
              })}

              <div className="h-px bg-white/10 my-1" />

              <p className="text-[9px] font-mono text-zinc-600 tracking-widest uppercase mb-1">
                关系类型
              </p>
              <div className="flex items-center gap-2 text-[10px] text-zinc-400">
                <span className="h-0.5 w-4 bg-violet-500" />
                博弈
              </div>
              <div className="flex items-center gap-2 text-[10px] text-zinc-400">
                <span className="h-0.5 w-4 bg-rose-500" style={{ borderTop: '1px dashed #f43f5e' }} />
                争议
              </div>
              <div className="flex items-center gap-2 text-[10px] text-zinc-400">
                <span className="h-0.5 w-4 bg-cyan-500" />
                时序
              </div>
              <div className="flex items-center gap-2 text-[10px] text-zinc-400">
                <span className="h-0.5 w-4 bg-amber-500" />
                语义
              </div>
            </div>

            {/* ===== 操作提示（底部居中）===== */}
            <div className="absolute hidden lg:block bottom-4 left-1/2 -translate-x-1/2 z-20 rounded-full border border-white/[0.06] bg-zinc-950/60 backdrop-blur-sm px-3 py-1">
              <p className="text-[9px] font-mono text-zinc-600 tracking-wider">
                点击节点聚焦关联 · 点击空白或 ESC 退出
              </p>
            </div>
          </div>
        )}

        {/* ===== 节点深度情报弹窗 ===== */}
        {detailOpen && selectedNode && <NodeDetailDialog
          key={selectedNode.id}
          onClose={() => setDetailOpen(false)}
          label={selectedNode.label}
          entityType={selectedNode.entityType}
        />}
      </main>
    </div>
  );
}
