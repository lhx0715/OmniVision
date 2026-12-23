import { useOmniVisionStore, ALL_CARD_TYPES } from '@/store/omnivision';
import { VIEW_CARDS, reportSpan } from '@/lib/reportView';
import { cn } from '@/lib/utils';
import type { CardType } from '@/types';
import SkeletonCard from './SkeletonCard';
import ReportCard from './ReportCard';
import GalleryCard from './cards/GalleryCard';

export default function BentoGrid({ onTagClick }: {onTagClick?: (tag: string) => void}) {
  const cards = useOmniVisionStore(s => s.cards);
  const cardsB = useOmniVisionStore(s => s.cardsB);
  const a = useOmniVisionStore(s => s.compareQueryA);
  const b = useOmniVisionStore(s => s.compareQueryB);
  const compare = useOmniVisionStore(s => s.compareMode);
  const loadingA = useOmniVisionStore(s => s.streamingCards);
  const loadingB = useOmniVisionStore(s => s.streamingCardsB);
  const phase = useOmniVisionStore(s => s.phase);
  const focused = useOmniVisionStore(s => s.focusedCardIndex);
  const view = useOmniVisionStore(s => s.viewMode);
  const images = useOmniVisionStore(s => s.images);

  const visible = VIEW_CARDS[view].filter(t =>
    (cards[t] || loadingA.includes(t) || (compare && (cardsB[t] || loadingB.includes(t)))));

  function content(type: CardType, secondary = false) {
    const data = (secondary ? cardsB : cards)[type];
    const pending = (secondary ? loadingB : loadingA).includes(type);
    return (
      <div key={type} data-card-type={type} className={cn(
        'min-w-0 relative rounded-2xl',
        focused === ALL_CARD_TYPES.indexOf(type) && 'ring-2 ring-emerald-400/70',
        !compare && reportSpan(type, visible),
      )}>
        {data ? <ReportCard type={type} data={data} onTagClick={onTagClick} /> : pending
          ? <SkeletonCard cardType={type} />
          : <p className="px-4 py-6 text-zinc-400 text-sm">暂无该维度的资料</p>}
      </div>
    );
  }

  if (!visible.length) return <p className="text-center py-10 text-sm text-zinc-400">此视角暂无资料，切换到「全部」查看其他卡片。</p>;

  if (compare) return <>
    {visible.map(type => <div key={type} className="grid gap-4 md:grid-cols-2">
      {[a,b].map((name,i) => <section key={i} className="min-w-0 grid grid-rows-[auto_1fr] gap-2">
        <h3 className={cn('text-sm font-medium truncate', i ? 'text-amber-300' : 'text-emerald-300')}>{i ? 'B' : 'A'} {name}</h3>
        {content(type, Boolean(i))}
      </section>)}
    </div>)}
  </>;

  return (
    <div className="grid grid-cols-1 md:grid-cols-6 gap-4 w-full">
      {visible.map(type => content(type))}
      {view === 'all' && phase === 'results' && images.length > 0 && (
        <div className="min-w-0 md:col-span-6" data-card-type="gallery"><GalleryCard images={images} /></div>
      )}
    </div>
  );
}
