import { Calendar, FolderInput, FolderMinus, Loader2, Trash2 } from 'lucide-react';
import { CARD_META, ENTITY_LABELS, type KnowledgeItem } from '@/lib/cardMeta';
import { cardPreview } from '@/lib/cardPreview';
import { cn } from '@/lib/utils';
import type { CardType } from '@/types';

const colors: Record<CardType, string> = {
  verdict: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300',
  timeline: 'border-cyan-400/20 bg-cyan-400/10 text-cyan-300',
  achievements: 'border-amber-400/20 bg-amber-400/10 text-amber-300',
  trends: 'border-sky-400/20 bg-sky-400/10 text-sky-300',
  darkside: 'border-rose-400/20 bg-rose-400/10 text-rose-300',
  gameplay: 'border-violet-400/20 bg-violet-400/10 text-violet-300',
};

interface Props {
  items: KnowledgeItem[];
  view?: 'list' | 'grid';
  onSelect: (item: KnowledgeItem) => void;
  onMove?: (id: string) => void;
  onDelete?: (id: string) => void;
  onRemove?: (item: KnowledgeItem) => void;
  moving?: string | null;
  busy?: boolean;
}

export default function KnowledgeCards({ items, view, onSelect, onMove, onDelete, onRemove, moving, busy }: Props) {
  const grid = view === 'grid';
  return (
    <section>
      <h2 className="mb-3 text-xs text-zinc-400">共 {items.length} 张收藏卡片</h2>
      <ul className={cn(grid ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4' : 'max-w-5xl space-y-2')}>
        {items.map(item => {
          const { cardType, entityName, entityType } = item;
          const meta = CARD_META[cardType];
          return (
            <li key={item.id} className={cn(
              'relative flex gap-2 rounded-xl border border-white/10 bg-zinc-900/50 p-2 transition-colors hover:border-white/20 focus-within:border-cyan-400/60',
              grid ? 'flex-col p-4' : 'items-center sm:gap-4 sm:px-4',
            )}>
              <div className="flex shrink-0 items-center gap-2">
                <span className={cn('rounded-md border px-1.5 py-1 text-[11px]', colors[cardType])}>
                  {meta?.label || '收藏'}
                </span>
                {grid && entityType && <span className="ml-auto text-xs text-zinc-400">{ENTITY_LABELS[entityType]}</span>}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="mb-1 truncate text-sm font-medium text-zinc-100">
                  <button type="button" className="max-w-full truncate text-left align-middle after:absolute after:inset-0"
                    aria-label={`查看${entityName}的${meta?.label || '收藏'}`} onClick={() => onSelect(item)}>
                    {entityName}
                  </button>
                </h3>
                <p className={cn('break-words text-xs leading-relaxed text-zinc-400', grid ? 'line-clamp-3' : 'truncate')}>
                  {cardPreview(cardType, item.cardPayload) || '暂无摘要'}
                </p>
              </div>
              <div className={cn('flex shrink-0 items-center', grid && 'border-t border-white/10 pt-2')}>
                <time dateTime={item.savedAt} className={cn('mr-auto items-center gap-1 text-xs text-zinc-400', grid ? 'flex' : 'mr-3 hidden lg:flex')}>
                  <Calendar className="size-3" />
                  {new Date(item.savedAt).toLocaleDateString('zh-CN')}
                </time>
                {onMove && (
                  <button type="button" title="移动到文件夹" aria-label={`移动${entityName}到文件夹`}
                    className="relative rounded-lg p-2 text-zinc-400 hover:bg-cyan-400/10 hover:text-cyan-300"
                    onClick={() => onMove(item.id)}>
                    <FolderInput className="size-4" />
                  </button>
                )}
                {onDelete && (
                  <button type="button" title="永久删除收藏" aria-label={`永久删除${entityName}收藏`}
                    className="relative rounded-lg p-2 text-zinc-400 hover:bg-rose-400/10 hover:text-rose-300"
                    onClick={() => onDelete(item.id)}>
                    <Trash2 className="size-4" />
                  </button>
                )}
                {onRemove && (
                  <button type="button" title="移到未分类" aria-label={`将${entityName}移到未分类`}
                    className="relative rounded-lg p-2 text-zinc-400 hover:bg-cyan-400/10 hover:text-cyan-300"
                    disabled={!!moving || busy} onClick={() => onRemove(item)}>
                    {moving === item.id ? <Loader2 className="size-4 animate-spin" /> : <FolderMinus className="size-4" />}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
