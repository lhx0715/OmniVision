import { useState } from 'react';
import type { AchievementsCardData } from '@/types';
import { CardFrame, Pager } from './CardFrame';

const PAGE_SIZE = 4;

export default function AchievementsCard({ data }: { data: AchievementsCardData }) {
  const [page, setPage] = useState(0);
  const items = data.items ?? [];
  return (
    <CardFrame type="achievements" data={data}>
      <dl className="grid grid-cols-2 gap-3">
        {items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((item,i) =>
          <div key={i} className="min-w-0 rounded-xl border border-white/5 bg-white/[.02] p-3 sm:p-4">
            <dt className="text-sm text-zinc-300">{item.label}</dt>
            <dd className="mt-2 text-lg md:text-2xl font-semibold text-emerald-300 tabular-nums">{item.metric}</dd>
            {item.context && <dd className="mt-1.5 text-xs text-zinc-400 leading-relaxed">{item.context}</dd>}
          </div>)}
      </dl>
      <Pager page={page} change={setPage} total={Math.ceil(items.length / PAGE_SIZE)} />
    </CardFrame>
  );
}
