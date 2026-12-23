import { useContext, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Expand, MessageSquare, X } from 'lucide-react';
import { CARD_META } from '@/lib/cardMeta';
import { ServiceContext } from '@/hooks/useService';
import { useExpand } from '@/hooks/useCardInteraction';
import { useOmniVisionStore, ALL_CARD_TYPES, ASKABLE_CARDS, EXPANDABLE_CARDS } from '@/store/omnivision';
import type { CardData, CardType } from '@/types';
import AskPanel from '../AskPanel';
import CardExpansion from '../CardExpansion';
import Collect from '../Collect';
import SaveToLibraryButton from '../SaveToLibraryButton';

const accents: Record<CardType, string> = {
  verdict: 'text-emerald-300',
  timeline: 'text-sky-300',
  achievements: 'text-emerald-300',
  trends: 'text-amber-300',
  darkside: 'text-rose-300',
  gameplay: 'text-sky-300',
};

export function CardFrame({ type, data, children }: { type: CardType; data: CardData; children: ReactNode }) {
  const title = CARD_META[type].label;
  const accent = accents[type];
  const canCollect = useOmniVisionStore(s => s.phase === 'results' && (s.cards[type] === data || s.cardsB[type] === data));
  const current = useOmniVisionStore(s => s.phase === 'results' && !s.compareMode && s.cards[type] === data);
  const live = useOmniVisionStore(s => s.engineMode === 'live') && current;
  const expanded = useOmniVisionStore(s => s.expandedCard === type) && live;
  const { accounts } = useContext(ServiceContext);
  const { expand } = useExpand();
  const [ask, setAsk] = useState(false);
  const toggle = () => {
    if (expanded) useOmniVisionStore.getState().setExpandedCard(null);
    else void expand(type, data);
  };
  return (
    <article className="dossier-card rounded-2xl p-5 md:p-6 h-full">
      <header className="mb-4 flex flex-wrap items-center gap-2">
        <h3 className={`flex items-center gap-2 mr-auto text-sm font-semibold ${accent}`}>
          <span className="font-mono text-xs opacity-80">0{ALL_CARD_TYPES.indexOf(type) + 1}</span>{title}
        </h3>
        {live && EXPANDABLE_CARDS.includes(type) && <button className="report-action" onClick={toggle} aria-expanded={expanded}>
          {expanded ? <X /> : <Expand />}{expanded ? '收起' : '展开'}
        </button>}
        {live && ASKABLE_CARDS.includes(type) && <button className="report-action" onClick={() => setAsk(!ask)} aria-expanded={ask}>
          {ask ? <X /> : <MessageSquare />}{ask ? '收起追问' : '追问'}
        </button>}
        {canCollect && <Collect type={type} data={data} />}
        {current && accounts && <SaveToLibraryButton cardType={type} cardPayload={data} />}
      </header>
      {children}
      {expanded && <CardExpansion cardType={type} />}
      {ask && live && <AskPanel cardType={type} />}
    </article>
  );
}

export function Pager({ page, total, change }: { page: number; total: number; change: (page: number) => void }) {
  if (total <= 1) return null;
  return (
    <div className="flex items-center justify-end gap-3 mt-4 text-xs tabular-nums text-zinc-300">
      <button className="report-action disabled:opacity-40" aria-label="上一页" disabled={!page} onClick={() => change(page - 1)}><ChevronLeft /></button>
      <span aria-live="polite">{page + 1} / {total}</span>
      <button className="report-action disabled:opacity-40" aria-label="下一页" disabled={page + 1 >= total} onClick={() => change(page + 1)}><ChevronRight /></button>
    </div>
  );
}
