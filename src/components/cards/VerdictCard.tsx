import type { VerdictCardData } from '@/types';
import { CardFrame } from './CardFrame';

export default function VerdictCard({ data, onTagClick }: { data: VerdictCardData; onTagClick?: (tag: string) => void }) {
  return (
    <CardFrame type="verdict" data={data}>
      <h2 className="text-xl md:text-2xl text-balance font-semibold leading-snug text-white">{data.title}</h2>
      {data.subtitle && <p className="mt-3 text-sm md:text-base leading-relaxed text-zinc-400">{data.subtitle}</p>}
      {!!data.tags?.length && <div className="mt-4 flex flex-wrap gap-2">
        {data.tags.map((tag,i) => <button key={i} type="button" disabled={!onTagClick} onClick={() => onTagClick?.(tag)}
          className="rounded-md bg-emerald-400/5 px-2.5 py-1 text-xs text-emerald-300 enabled:hover:bg-emerald-400/20"># {tag}</button>)}
      </div>}
    </CardFrame>
  );
}
