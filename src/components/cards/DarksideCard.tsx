import { useState } from 'react';
import type { DarksideCardData } from '@/types';
import { CardFrame, Pager } from './CardFrame';

const PAGE_SIZE = 4;
const levels = { high: '高', medium: '中', low: '低' };

export default function DarksideCard({ data }: { data: DarksideCardData }) {
  const [page, setPage] = useState(0);
  const items = data.controversies ?? [];
  return (
    <CardFrame type="darkside" data={data}>
      <ul className="space-y-4">
        {items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((item, i) =>
          <li key={i} className="rounded-xl border border-rose-400/10 bg-rose-400/[.035] p-4">
            <h4 className="text-[15px] text-zinc-100 font-semibold">{item.title}</h4>
            {item.detail && <p className="mt-2 text-sm text-zinc-400 leading-relaxed">{item.detail}</p>}
            {item.severity && item.severity !== 'low' && <p className="mt-2 text-xs text-rose-300">模型关注度 · {levels[item.severity]}</p>}
          </li>)}
      </ul>
      <Pager page={page} change={setPage} total={Math.ceil(items.length / PAGE_SIZE)} />
    </CardFrame>
  );
}
