import { LayoutGrid, TrendingUp, TriangleAlert, Network } from 'lucide-react';
import { VIEW_CARDS } from '@/lib/reportView';
import { useOmniVisionStore } from '@/store/omnivision';

const views = [
  ['all', '全部', LayoutGrid],
  ['positive', '数据', TrendingUp],
  ['critical', '争议', TriangleAlert],
  ['game', '关系', Network],
] as const;

export default function ViewSwitcher() {
  const view = useOmniVisionStore(s => s.viewMode);
  const cards = useOmniVisionStore(s => s.cards);
  const other = useOmniVisionStore(s => s.compareMode ? s.cardsB : null);
  const available = views.filter(([mode]) => mode === 'all' ||
    VIEW_CARDS[mode].some(type => type !== 'verdict' && (cards[type] || other?.[type])));
  const usefulGallery = useOmniVisionStore(s => !s.compareMode && s.images.length > 0);
  const change = useOmniVisionStore(s => s.setViewMode);
  if (available.length <= 2 && !usefulGallery) return null;
  return (
    <div role="group" aria-label="信息视角切换" className="flex self-start items-stretch rounded-xl border border-white/10 p-1 bg-white/[.015]">
      {available.map(([mode,label,Icon]) =>
        <button key={mode} type="button" aria-pressed={view === mode} onClick={() => change(mode)}
          className="flex items-center gap-1.5 px-2 sm:px-4 py-2 text-[13px] rounded-lg text-zinc-400 hover:text-white aria-pressed:bg-emerald-300/10 aria-pressed:text-emerald-300">
          <Icon size={15} />{label}
        </button>)}
    </div>
  );
}
