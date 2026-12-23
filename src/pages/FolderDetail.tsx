import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, FolderOpen, Network, Loader2, ShieldAlert,
  Sparkles, RefreshCw, Inbox, Circle, Share2,
} from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { accountJson, accountError } from '@/lib/accountApi';
import AccountNotice from '@/components/AccountNotice';
import KnowledgeCards from '@/components/KnowledgeCards';
import { cn } from '@/lib/utils';
import LibraryCardDetail from '@/components/LibraryCardDetail';
import type { KnowledgeItem, FolderSummary, FolderGraphMeta } from '@/lib/cardMeta';

/**
 * 文件夹详情页（路由 /folder/:id）
 *
 * - 显示文件夹信息 + 卡片列表（抽屉风格）
 * - 图谱操作区：未生成 → "生成知识图谱"按钮；已生成 → 元信息 + 查看图谱 + 重新生成
 */
export default function FolderDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const authUser = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);

  const [folder, setFolder] = useState<FolderSummary | null>(null);
  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [selectedItem, setSelectedItem] = useState<KnowledgeItem | null>(null);

  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [moving, setMoving] = useState<string | null>(null);

  useEffect(() => {
    if (!authUser || !id) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setLoadError(null);
    setFolder(null);
    setSelectedItem(null);
    setMessage('');
    Promise.all([
      accountJson<{ folders: FolderSummary[] }>('/api/folders', { signal }),
      accountJson<{ items: KnowledgeItem[] }>(`/api/folders/${id}/items`, { signal }),
    ]).then(([{ folders }, { items }]) => {
      if (signal.aborted) return;
      const folder = folders.find(f => f.id === id);
      if (!folder) throw new Error('没有找到该文件夹');
      setFolder(folder);
      setItems(items);
    }).catch(err => {
      if (!signal.aborted) setLoadError(accountError(err));
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [authUser, id, revision]);

  const handleGenerate = async () => {
    if (!id || generating) return;
    setError(null);
    setMessage('');
    setGenerating(true);
    try {
      const { graph } = await accountJson<{ graph: FolderGraphMeta }>(
        `/api/folders/${id}/generate-graph`, { method: 'POST' }, 120_000,
      );
      setFolder(prev => prev?.id === id ? { ...prev, graph } : prev);
      setMessage(graph.nodeCount ? '知识图谱已更新' : '未提取到实体，请尝试添加更多卡片。');
    } catch (error) {
      setError(accountError(error));
    } finally {
      setGenerating(false);
    }
  };

  // 移出文件夹保留收藏，真正删除只能在知识库确认后进行。
  const handleRemove = async (item: KnowledgeItem) => {
    if (moving || generating) return;
    setMoving(item.id);
    setError(null);
    setMessage('');
    try {
      await accountJson(`/api/library/${item.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId: null }),
      });
      setItems(prev => prev.filter(i => i.id !== item.id));
      setMessage(`「${item.entityName}」已移至未分类。${folder?.graph ? '下次打开图谱时会自动更新。' : ''}`);
    } catch (err) {
      setError(accountError(err));
    } finally {
      setMoving(null);
    }
  };

  // 未登录
  if (!authLoading && !authUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <div className="text-center space-y-4">
          <ShieldAlert className="h-12 w-12 text-cyan-400/60 mx-auto" />
          <p className="text-zinc-400 font-mono text-sm tracking-wider">请先登录以查看文件夹</p>
          <button
            onClick={() => navigate('/')}
            className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-4 py-2 text-sm text-cyan-300 hover:bg-cyan-500/20 transition-colors font-mono tracking-wider"
          >
            返回首页
          </button>
        </div>
      </div>
    );
  }

  if (authLoading || (loading && !folder)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <Loader2 className="h-6 w-6 text-cyan-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-tr from-zinc-950 via-neutral-950 to-zinc-900 text-zinc-200">
      {/* 顶部辉光 */}
      <div className="pointer-events-none fixed top-0 left-1/2 -translate-x-1/2 h-[300px] w-[600px] rounded-full bg-cyan-500/[0.04] blur-[120px]" />

      {/* Header */}
      <header className="relative z-10 flex flex-wrap gap-3 items-center justify-between px-4 sm:px-6 py-4 border-b border-white/[0.03]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => navigate('/library')}
            className="flex items-center gap-1.5 text-xs font-mono text-zinc-500 hover:text-cyan-300 transition-colors tracking-wider shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            知识库
          </button>
          <div className="h-4 w-px bg-white/10 shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <FolderOpen className="h-4 w-4 text-cyan-400 shrink-0" />
            <h1 className="font-mono text-sm tracking-[0.25em] text-zinc-200 uppercase truncate">
              {folder?.name || '文件夹'}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-4 text-[10px] font-mono text-zinc-400 tracking-wider uppercase shrink-0">
          <span>{items.length} 卡片</span>
          {folder?.graph && (
            <>
              <span className="text-zinc-500">/</span>
              <span className="text-violet-400/80">{folder.graph.nodeCount} 节点</span>
            </>
          )}
        </div>
      </header>

      <div className="relative mx-6">
        <AccountNotice error={loadError} retry={() => setRevision(n => n + 1)} />
        <AccountNotice error={error} dismiss={() => setError(null)} />
        {message && <p role="status" className="py-2 text-sm text-cyan-300">{message}</p>}
      </div>
      {!loadError && <>
      {/* 图谱操作区 */}
      <section className="relative z-10 border-b border-white/[0.03] px-6 py-4">
        {folder?.graph ? (
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-500 tracking-wider">
              <Network className="h-3.5 w-3.5 text-violet-400" />
              <span>已生成图谱</span>
              <span className="text-zinc-500">·</span>
              <span className="flex items-center gap-1">
                <Circle className="h-2 w-2 text-emerald-400" />
                {folder.graph.nodeCount} 节点
              </span>
              <span className="text-zinc-500">·</span>
              <span className="flex items-center gap-1">
                <Share2 className="h-2.5 w-2.5 text-violet-400" />
                {folder.graph.edgeCount} 关系
              </span>
              <span className="text-zinc-500">·</span>
              <span>v{folder.graph.version}</span>
              <span className="text-zinc-500">·</span>
              <span>{folder.graph.generatedAt.slice(0, 10)}</span>
            </div>
            <button
              onClick={() => navigate(`/folder/${id}/graph`)}
              className="flex items-center gap-1.5 rounded-md border border-violet-500/30 bg-violet-500/10 px-3 py-1.5 text-[11px] font-mono text-violet-300 hover:bg-violet-500/20 hover:border-violet-500/50 transition-all tracking-wider uppercase"
            >
              <Network className="h-3 w-3" />
              查看知识图谱
            </button>
            <button
              onClick={handleGenerate}
              disabled={generating || !!moving}
              className="flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.02] px-3 py-1.5 text-[11px] font-mono text-zinc-400 hover:text-cyan-300 hover:border-cyan-500/30 transition-all tracking-wider uppercase disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {generating ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
              {generating ? '生成中...' : '重新生成'}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-[10px] font-mono text-zinc-400 tracking-wider">
              该文件夹尚未生成知识图谱
            </span>
            <button
              onClick={handleGenerate}
              disabled={generating || !!moving || items.length === 0}
              className={cn(
                'flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[11px] font-mono tracking-wider uppercase transition-all',
                generating || items.length === 0
                  ? 'border-white/10 text-zinc-400 cursor-not-allowed'
                  : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 hover:border-cyan-500/50',
              )}
            >
              {generating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
              {generating ? '生成中...' : '生成知识图谱'}
            </button>
            {items.length === 0 && (
              <span className="text-[10px] font-mono text-zinc-500 tracking-wider">
                文件夹为空，无法生成
              </span>
            )}
          </div>
        )}
      </section>

      {/* 卡片列表 */}
      <main className="relative z-10 flex-1 p-6">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-5 w-5 text-cyan-400 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="relative mb-6">
              <Inbox className="h-16 w-16 text-zinc-500" />
              <div className="absolute inset-0 rounded-full bg-cyan-500/5 blur-xl" />
            </div>
            <p className="font-mono text-sm text-zinc-500 tracking-wider mb-1">文件夹空置</p>
            <p className="text-xs text-zinc-400 max-w-xs">
              在搜索结果页收藏卡片时选择此文件夹，卡片将归档至此
            </p>
          </div>
        ) : (
          <KnowledgeCards items={items} onSelect={setSelectedItem} onRemove={handleRemove}
            moving={moving} busy={generating} />
        )}
      </main>
      </>}

      {/* 卡片回看层 */}
      {selectedItem && (
        <LibraryCardDetail item={selectedItem} onClose={() => setSelectedItem(null)} />
      )}
    </div>
  );
}
