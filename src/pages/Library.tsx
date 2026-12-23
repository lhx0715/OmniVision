import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, BookMarked, LayoutList, LayoutGrid, Search,
  Check, FolderOpen, FolderPlus, Network, Loader2, FileText,
  ShieldAlert, Inbox, ChevronRight, AlertCircle,
} from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { accountJson, accountError } from '@/lib/accountApi';
import AccountNotice from '@/components/AccountNotice';
import KnowledgeCards from '@/components/KnowledgeCards';
import { cn } from '@/lib/utils';
import LibraryCardDetail from '@/components/LibraryCardDetail';
import UserMenu from '@/components/UserMenu';
import type { CardType } from '@/types';
import FolderSelectDialog from '@/components/FolderSelectDialog';

// ===== 类型与卡片元数据（提取至 src/lib/cardMeta.ts，避免与 LibraryCardDetail 循环依赖） =====

import { CARD_META } from '@/lib/cardMeta';
import type { KnowledgeItem, FolderSummary } from '@/lib/cardMeta';

// ===== 主组件 =====

export default function Library() {
  const navigate = useNavigate();
  const authUser = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);

  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [filterCardType, setFilterCardType] = useState<CardType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [stats, setStats] = useState({ totalItems: 0, totalEntities: 0, totalRelations: 0 });
  const [selectedItem, setSelectedItem] = useState<KnowledgeItem | null>(null);

  // 文件夹分类
  const [folders, setFolders] = useState<FolderSummary[]>([]);
  const [activeFolderId, setActiveFolderId] = useState<string | 'all' | 'null'>('all');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolderLoading, setCreatingFolderLoading] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

  const [revision, setRevision] = useState(0);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const reload = () => setRevision(n => n + 1);

  // 合并连续输入，并中止旧请求，避免慢响应覆盖新的筛选结果。
  useEffect(() => {
    if (!authUser) return;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setItemsError(null);
    const timer = setTimeout(async () => {
      const params = new URLSearchParams();
      if (filterCardType !== 'all') params.set('cardType', filterCardType);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (activeFolderId !== 'all') params.set('folderId', activeFolderId);
      try {
        const { items } = await accountJson<{ items: KnowledgeItem[] }>(`/api/library?${params}`, { signal });
        if (!signal.aborted) setItems(items);
      } catch (error) {
        if (!signal.aborted) setItemsError(accountError(error));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }, searchQuery ? 200 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [authUser, filterCardType, searchQuery, activeFolderId, revision]);

  useEffect(() => {
    if (!authUser) return;
    const controller = new AbortController();
    const { signal } = controller;
    setFolderError(null);
    accountJson<{ stats: typeof stats }>('/api/library/stats', { signal })
      .then(data => { if (!signal.aborted) setStats(data.stats); })
      .catch(error => { if (!signal.aborted) setFolderError(accountError(error)); });
    accountJson<{ folders: FolderSummary[] }>('/api/folders', { signal })
      .then(data => {
        if (signal.aborted) return;
        setFolders(data.folders);
        setActiveFolderId(id => id === 'null' || data.folders.some(f => f.id === id) ? id : 'all');
      })
      .catch(error => { if (!signal.aborted) setFolderError(accountError(error)); });
    return () => controller.abort();
  }, [authUser, revision]);

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const handleCreateFolder = async () => {
    const name = newFolderName.trim();
    if (!name || creatingFolderLoading) return;
    setCreatingFolderLoading(true);
    setFolderError(null);
    try {
      await accountJson('/api/folders', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
      });
      setNewFolderName('');
      setCreatingFolder(false);
      reload();
    } catch (error) {
      setFolderError(accountError(error));
    } finally {
      setCreatingFolderLoading(false);
    }
  };

  const handleCreateFolderKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleCreateFolder();
    } else if (e.key === 'Escape') {
      setCreatingFolder(false);
      setNewFolderName('');
    }
  };

  const handleMove = async (folderId: string | null) => {
    if (!moving) return;
    setActionError(null);
    setStatus('');
    setMoving(null);
    try {
      await accountJson(`/api/library/${moving}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folderId }),
      });
      setStatus(folderId ? '已移动到目标文件夹' : '已移到未分类');
      reload();
    } catch (error) {
      setActionError(accountError(error));
    }
  };

  const handleDelete = async (id: string) => {
    const item = items.find(i => i.id === id);
    if (!item || !window.confirm(`确定永久删除「${item.entityName}」的${CARD_META[item.cardType]?.label || ''}收藏吗？删除后无法恢复。`)) return;
    setActionError(null);
    setStatus('');
    try {
      await accountJson(`/api/library/${id}`, { method: 'DELETE' });
      setItems(prev => prev.filter(i => i.id !== id));
      setStatus('收藏已删除');
      reload();
    } catch (error) {
      setActionError(accountError(error));
    }
  };

  // 未登录引导
  if (!authLoading && !authUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <div className="text-center space-y-4">
          <ShieldAlert className="h-12 w-12 text-emerald-400/60 mx-auto" />
          <p className="text-zinc-400 font-mono text-sm tracking-wider">请先登录以访问个人知识库</p>
          <button
            onClick={() => navigate('/')}
            className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm text-emerald-300 hover:bg-emerald-500/20 transition-colors font-mono tracking-wider"
          >
            返回首页
          </button>
        </div>
      </div>
    );
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950">
        <Loader2 className="h-6 w-6 text-emerald-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-tr from-zinc-950 via-neutral-950 to-zinc-900 text-zinc-200">
      {/* 顶部辉光 */}
      <div className="pointer-events-none fixed top-0 left-1/2 -translate-x-1/2 h-[300px] w-[600px] rounded-full bg-cyan-500/[0.04] blur-[120px]" />

      {/* Header */}
      <header className="relative z-10 flex flex-wrap gap-3 items-center justify-between px-4 sm:px-6 py-4 border-b border-white/[0.03]">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-1.5 text-xs font-mono text-zinc-500 hover:text-emerald-300 transition-colors tracking-wider"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回
          </button>
          <div className="h-4 w-px bg-white/10" />
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4 text-cyan-400" />
            <h1 className="font-mono text-sm tracking-[0.25em] text-zinc-200 uppercase">云端收藏</h1>
          </div>
        </div>

        {/* 统计 + 图谱入口 */}
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-4 text-[10px] font-mono text-zinc-400 tracking-wider uppercase">
            <span>{stats.totalItems} 档案</span>
            <span className="text-zinc-500">/</span>
            <span>{stats.totalEntities} 实体</span>
            <span className="text-zinc-500">/</span>
            <span>{stats.totalRelations} 关系</span>
          </div>
          <button onClick={() => navigate('/studio')} className="text-xs text-emerald-300">本机知识库</button>
          <button
            onClick={() => navigate('/graph')}
            className="flex items-center gap-1.5 rounded-md border border-violet-500/20 bg-violet-500/[0.04] px-2.5 py-1 text-violet-300 transition-colors hover:border-violet-500/40 hover:bg-violet-500/10 text-[10px] font-mono tracking-widest uppercase"
          >
            <Network className="h-3 w-3" />
            知识图谱
          </button>
          <button
            onClick={() => navigate('/graph-library')}
            className="flex items-center gap-1.5 rounded-md border border-violet-500/20 bg-violet-500/[0.04] px-2.5 py-1 text-violet-300 transition-colors hover:border-violet-500/40 hover:bg-violet-500/10 text-[10px] font-mono tracking-widest uppercase"
          >
            <FolderOpen className="h-3 w-3" />
            探索图谱
          </button>
          <UserMenu />
        </div>
      </header>

      {/* 工具栏 */}
      <div className="relative z-10 flex items-center gap-3 px-6 py-3 border-b border-white/[0.03] flex-wrap">
        {/* 搜索 */}
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            maxLength={500} aria-label="搜索知识库" placeholder="搜索主题和卡片内容…"
            className="w-full rounded-lg border border-white/[0.06] bg-white/[0.02] pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-400 outline-none focus:border-cyan-500/30"
          />
        </div>

        {/* 卡片类型筛选 */}
        <div className="flex items-center gap-1 flex-wrap">
          <button
            onClick={() => setFilterCardType('all')}
            className={cn(
              'rounded-md px-2.5 py-1 text-[10px] font-mono tracking-wider uppercase transition-colors',
              filterCardType === 'all'
                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                : 'text-zinc-400 border border-white/[0.04] hover:text-zinc-400'
            )}
          >
            全部
          </button>
          {(Object.keys(CARD_META) as CardType[]).map((ct) => (
            <button
              key={ct}
              onClick={() => setFilterCardType(ct)}
              className={cn(
                'rounded-md px-2.5 py-1 text-[10px] font-mono tracking-wider uppercase transition-colors',
                filterCardType === ct
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                  : 'text-zinc-400 border border-white/[0.04] hover:text-zinc-400'
              )}
            >
              {CARD_META[ct].label}
            </button>
          ))}
        </div>

        {/* 视图切换 */}
        <div className="flex items-center gap-1 ml-auto">
          <button
            onClick={() => setViewMode('list')}
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-md border transition-colors',
              viewMode === 'list'
                ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300'
                : 'border-white/[0.04] text-zinc-400 hover:text-zinc-400'
            )}
            title="抽屉视图"
          >
            <LayoutList className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setViewMode('grid')}
            className={cn(
              'flex h-7 w-7 items-center justify-center rounded-md border transition-colors',
              viewMode === 'grid'
                ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300'
                : 'border-white/[0.04] text-zinc-400 hover:text-zinc-400'
            )}
            title="面板视图"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 内容区 — 两栏：左侧文件夹侧边栏 + 右侧卡片列表 */}
      <main className="relative z-10 flex-1 flex flex-col md:flex-row">
        {/* 左侧文件夹侧边栏 */}
        <aside className="w-full md:w-56 max-h-56 md:max-h-none shrink-0 border-r border-white/[0.03] p-3 space-y-0.5 overflow-y-auto">
          <div className="px-2 pb-2 pt-1 flex items-center gap-1.5">
            <FolderOpen className="h-3 w-3 text-zinc-400" />
            <span className="text-[9px] font-mono text-zinc-400 tracking-widest uppercase">FOLDERS · 分类</span>
          </div>

          <FolderNavItem
            icon={<Inbox className="h-3.5 w-3.5" />}
            label="全部"
            count={stats.totalItems}
            active={activeFolderId === 'all'}
            onClick={() => setActiveFolderId('all')}
          />
          <FolderNavItem
            icon={<FileText className="h-3.5 w-3.5" />}
            label="未分类"
            count={null}
            active={activeFolderId === 'null'}
            onClick={() => setActiveFolderId('null')}
          />

          {folders.length > 0 && <div className="h-px bg-white/[0.04] my-2" />}

          {folders.map((f) => (
            <FolderNavItem
              key={f.id}
              icon={<FolderOpen className="h-3.5 w-3.5" />}
              label={f.name}
              count={f.itemCount}
              hasGraph={!!f.graph}
              active={activeFolderId === f.id}
              onClick={() => setActiveFolderId(f.id)}
              onOpen={() => navigate(`/folder/${f.id}`)}
            />
          ))}

          {/* 新建文件夹 */}
          {creatingFolder ? (
            <div className="flex items-center gap-1.5 rounded-md border border-cyan-500/30 bg-cyan-500/[0.04] px-2 py-1.5 mt-1 animate-fade-in">
              <FolderPlus className="h-3 w-3 text-cyan-400 shrink-0" />
              <input
                autoFocus
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={handleCreateFolderKeyDown}
                maxLength={100} aria-label="文件夹名称" placeholder="名称…"
                className="flex-1 min-w-0 bg-transparent text-[11px] text-zinc-100 placeholder:text-zinc-400 font-mono outline-none tracking-wider"
              />
              {creatingFolderLoading ? (
                <Loader2 className="h-3 w-3 text-cyan-400 animate-spin shrink-0" />
              ) : (
                <button title="确认创建" disabled={!newFolderName.trim()} onClick={handleCreateFolder}>
                  <Check className="size-4 text-cyan-300" />
                </button>
              )}
            </div>
          ) : (
            <button
              onClick={() => {
                setCreatingFolder(true);
                setNewFolderName('');
              }}
              className="w-full flex items-center gap-1.5 rounded-md border border-dashed border-white/10 px-2 py-1.5 mt-1 text-[10px] font-mono text-zinc-400 hover:text-cyan-300 hover:border-cyan-500/30 transition-colors tracking-wider uppercase"
            >
              <FolderPlus className="h-3 w-3" />
              新建文件夹
            </button>
          )}

          {/* 创建文件夹错误提示 */}
          {folderError && (
            <div className="flex items-start gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/[0.04] px-2 py-1.5 mt-1 animate-fade-in">
              <AlertCircle className="h-3 w-3 text-rose-400 shrink-0 mt-0.5" />
              <span className="text-[10px] text-rose-300 font-mono leading-relaxed">{folderError}</span>
            </div>
          )}
        </aside>

        {/* 右侧卡片列表 */}
        <div className="flex-1 min-w-0 p-4 md:p-6 overflow-y-auto">
          <AccountNotice error={actionError} dismiss={() => setActionError(null)} />
          {status && <p role="status" className="mb-2 text-sm text-cyan-300">{status}</p>}
          {itemsError ? (
            <AccountNotice error={itemsError} retry={reload} />
          ) : loading ? (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-5 w-5 text-cyan-400 animate-spin" />
            </div>
          ) : !items.length && (searchQuery || filterCardType !== 'all' || activeFolderId !== 'all') ? (
            <div className="py-20 text-center text-sm text-zinc-400">
              <p>没有符合条件的收藏</p>
              <button className="mt-3 text-cyan-300" onClick={() => {
                setSearchQuery(''); setFilterCardType('all'); setActiveFolderId('all');
              }}>清除筛选</button>
            </div>
          ) : items.length === 0 ? (
            <EmptyState />
          ) : (
            <KnowledgeCards items={items} view={viewMode} onMove={setMoving} onDelete={handleDelete} onSelect={setSelectedItem} />
          )}
        </div>
      </main>

      {moving && <FolderSelectDialog onClose={() => setMoving(null)} onConfirm={handleMove} />}
      {/* 卡片回看层 — 点击条目复现原始卡片完整内容 */}
      {selectedItem && (
        <LibraryCardDetail item={selectedItem} onClose={() => setSelectedItem(null)} />
      )}
    </div>
  );
}

// ===== 文件夹侧边栏项 =====

function FolderNavItem({
  icon,
  label,
  count,
  hasGraph,
  active,
  onClick,
  onOpen,
}: {
  icon: React.ReactNode;
  label: string;
  count: number | null;
  hasGraph?: boolean;
  active: boolean;
  onClick: () => void;
  onOpen?: () => void;
}) {
  return (
    <div
      className={cn(
        'group/folder relative flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-all',
        active
          ? 'bg-cyan-500/10 border border-cyan-500/30'
          : 'border border-transparent hover:bg-white/[0.03] hover:border-white/[0.04]',
      )}
    >
      <span className={cn('shrink-0', active ? 'text-cyan-300' : 'text-zinc-500')}>{icon}</span>
      <button type="button" aria-pressed={active} onClick={onClick}
        className={cn('flex-1 truncate text-left text-xs after:absolute after:inset-0', active ? 'text-zinc-100' : 'text-zinc-400')}>
        {label}
      </button>
      {hasGraph && (
        <span
          className="shrink-0 h-1.5 w-1.5 rounded-full bg-violet-400 shadow-[0_0_6px_rgba(139,92,246,0.6)]"
          title="已生成知识图谱"
        />
      )}
      {count !== null && count > 0 && (
        <span className="shrink-0 text-[9px] font-mono text-zinc-400">{count}</span>
      )}
      {onOpen && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          className="relative shrink-0 p-1 text-zinc-400 hover:text-cyan-300 transition-all"
          title="打开文件夹" aria-label={`打开文件夹${label}`}
        >
          <ChevronRight className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

// ===== 空状态 =====

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="relative mb-6">
        <Inbox className="h-16 w-16 text-zinc-500" />
        <div className="absolute inset-0 rounded-full bg-cyan-500/5 blur-xl" />
      </div>
      <p className="font-mono text-sm text-zinc-500 tracking-wider mb-1">档案柜空置</p>
      <p className="text-xs text-zinc-400 max-w-xs">
        搜索关键词后，点击卡片右上角的收藏按钮，将情报存入你的个人知识库
      </p>
    </div>
  );
}
