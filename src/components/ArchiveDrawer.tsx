import { useEffect, useRef, useState } from 'react';
import { Archive, X, Trash2 } from 'lucide-react';
import { useOmniVisionStore } from '@/store/omnivision';
import { clearArchive, formatRelativeTime } from '@/lib/archive';
import { clearResultSnapshots } from '@/lib/resultCache';
import { useArchive } from '@/hooks/useArchive';
import { ENTITY_LABELS } from '@/lib/cardMeta';
import { detectCompare } from '@/lib/compare';
import type { EntityType } from '@/types';

interface Props {
  onSelect: (query: string, entityType: EntityType | null) => void;
}

export default function ArchiveDrawer(props: Props) {
  const open = useOmniVisionStore(s => s.archiveOpen);
  return open ? <ArchiveContent {...props} /> : null;
}

function ArchiveContent({ onSelect }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const entries = useArchive();
  const [filter, setFilter] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState(false);
  const close = () => {
    dialog.current?.close();
    useOmniVisionStore.getState().setArchiveOpen(false);
  };
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);

  function remove(query?: string) {
    setConfirm(false);
    if (!clearArchive(query)) return setError(true);
    clearResultSnapshots(query);
    useOmniVisionStore.setState(s => ({ history: query ? s.history.filter(h => h.query !== query) : [] }));
    setError(false);
  }
  const matching = entries.filter(e => e.query.toLowerCase().includes(filter.toLowerCase().trim()));
  return (
    <dialog className="archive-modal" ref={dialog} aria-label="情报档案库" onCancel={close}
      onClick={e => { if (e.target === dialog.current) close(); }}>
      <div className="h-full flex flex-col p-5">
        <div className="section-heading">
          <h2 className="flex items-center gap-2 font-semibold"><Archive className="text-emerald-300" size={19} />情报档案库 · {entries.length}</h2>
          <button onClick={close} aria-label="关闭档案库"><X /></button>
        </div>
        <p className="text-xs leading-relaxed text-zinc-400">记录仅保存在当前浏览器。页面刷新后，回看会重新检索。</p>
        <input type="search" aria-label="搜索档案" placeholder="搜索档案" value={filter} onChange={e => { setFilter(e.target.value); setConfirm(false); }}
          className="my-4 bg-black/20 border border-white/10 px-3 py-2.5 rounded-lg text-sm focus:outline-emerald-300" />
        <ul className="overflow-y-auto flex-1 divide-y divide-white/10">
          {!matching.length && <li className="py-14 text-sm text-center text-zinc-400">{entries.length ? '没有匹配的档案' : '完成首次检索后，记录会显示在这里。'}</li>}
          {matching.map(item => (
            <li key={item.query} className="flex items-center gap-2">
              <button className="flex-1 min-w-0 text-left py-4 hover:text-emerald-300" onClick={() => { close(); onSelect(item.query, item.entityType); }}>
                <span className="block truncate font-medium">{item.query}</span>
                <span className="mt-1.5 block text-xs text-zinc-400">
                  {item.engineMode === 'mock' ? '本地示例' : '联网检索'} · {detectCompare(item.query).isCompare ? '双项对比' : ENTITY_LABELS[item.entityType] || '主题'} · {formatRelativeTime(item.timestamp)}
                </span>
              </button>
              <button className="p-3 text-zinc-400 hover:text-rose-300" onClick={() => remove(item.query)} aria-label={`删除档案 ${item.query}`}><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
        {error && <p role="alert">浏览器无法删除记录，请检查站点存储权限。</p>}
        {!!entries.length && <div className="flex items-center gap-3 mt-4">
          <button className="report-action" onClick={() => confirm ? remove() : setConfirm(true)}><Trash2 />{confirm ? '确认删除全部记录' : '清空档案'}</button>
          {confirm && <button className="report-action" onClick={() => setConfirm(false)}>取消</button>}
        </div>}
      </div>
    </dialog>
  );
}
