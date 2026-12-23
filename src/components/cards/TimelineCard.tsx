import { useEffect, useState } from 'react';
import type { TimelineCardData } from '@/types';
import { useOmniVisionStore } from '@/store/omnivision';
import { CardFrame, Pager } from './CardFrame';
import { VIEW_CARDS } from '@/lib/reportView';
import { CARD_META } from '@/lib/cardMeta';

const PAGE_SIZE = 8;

export default function TimelineCard({ data }: { data: TimelineCardData }) {
  const [page, setPage] = useState(0);
  const [localFocus, setLocalFocus] = useState<number | null>(null);
  const shared = useOmniVisionStore(s => s.cards.timeline === data && !s.compareMode);
  const sharedFocus = useOmniVisionStore(s => s.focusedTimelineIndex);
  const setSharedFocus = useOmniVisionStore(s => s.setFocusedTimelineIndex);
  const cards = useOmniVisionStore(s => s.cards);
  const view = useOmniVisionStore(s => s.viewMode);
  const focus = shared ? sharedFocus : localFocus;
  const setFocus = shared ? setSharedFocus : setLocalFocus;
  const events = data.events ?? [];
  const start = page * PAGE_SIZE;
  useEffect(() => {
    if (focus !== null) setPage(Math.floor(focus / PAGE_SIZE));
  }, [focus]);

  return (
    <CardFrame type="timeline" data={data}>
      <ol className="ml-1.5 border-l border-sky-400/25">
        {events.slice(start, start + PAGE_SIZE).map((event, i) => {
          const selected = focus === start + i;
          return <li key={start + i} className={`relative pl-5 pb-5 last:pb-0 ${selected ? 'bg-sky-400/5 rounded-r-lg' : ''}`}>
            <button type="button" className="text-left w-full group" aria-pressed={selected}
              onClick={() => setFocus(selected ? null : start + i)}>
              <span className={`absolute -left-[5px] top-2 h-[9px] w-[9px] rounded-full ring-4 ring-sky-400/10 ${selected ? 'bg-white' : 'bg-sky-400'}`} />
              <span className="text-sky-300 font-medium text-sm mr-3 tabular-nums">{event.year}</span>
              <span className="text-zinc-100 group-hover:text-sky-200 font-semibold text-sm">{event.title}</span>
            </button>
            {event.description && <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-400">{event.description}</p>}
            {selected && shared && <div className="flex flex-wrap gap-2 mt-2 pb-2 text-xs">
              {VIEW_CARDS[view].filter(t => t !== 'timeline' && cards[t]).map(t =>
                <button key={t} className="text-sky-300 hover:underline" onClick={() => {
                  document.querySelector(`[data-card-type="${t}"]`)?.scrollIntoView({block: 'center'});
                  setFocus(null);
                }}>{CARD_META[t].label} ↗</button>)}
            </div>}
          </li>;
        })}
      </ol>
      <Pager page={page} total={Math.ceil(events.length / PAGE_SIZE)} change={p => { setPage(p); setFocus(null); }} />
    </CardFrame>
  );
}
