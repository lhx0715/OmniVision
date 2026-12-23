import { useState } from 'react';
import { ChevronDown, ExternalLink, LibraryBig } from 'lucide-react';
import { useOmniVisionStore } from '@/store/omnivision';
import { isWebLink } from '@/lib/utils';

const names: Record<string, string> = {
  searxng: 'SearXNG', tavily: 'Tavily', serper: 'Serper', github: 'GitHub',
  exa: 'Exa', duckduckgo: 'DuckDuckGo', wikipedia: 'Wikipedia', openverse: 'Openverse',
};

export default function SourcesPanel({ secondary = false }: { secondary?: boolean }) {
  const sources = useOmniVisionStore(s => secondary ? s.sourcesB : s.sources);
  const stats = useOmniVisionStore(s => secondary ? null : s.sourceStats);
  const name = useOmniVisionStore(s => secondary ? s.compareQueryB : s.compareQueryA);
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState('');
  const links = sources.filter(s => isWebLink(s.url));
  if (!links.length) return null;
  const display = links.filter(s => [s.title,s.url,s.source].join(' ').toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <section aria-label="参考来源列表" className="min-w-0 rounded-xl border border-white/10 text-sm text-zinc-300">
      <button type="button" className="flex w-full gap-2.5 items-center py-3 px-4 text-left hover:text-emerald-300"
        aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
        <LibraryBig className="text-emerald-300 shrink-0" size={16} />
        {name && <span className="truncate max-w-[40%]">{name}</span>}
        参考来源 · {links.length}
        <ChevronDown size={16} className={`ml-auto ${expanded ? 'rotate-180' : ''}`} />
      </button>
      {expanded && <div className="px-4 pb-4">
        {stats && <div className="flex flex-wrap gap-3 text-xs text-zinc-400 pb-3">
          {Object.entries(stats.bySource).map(([key,count]) => <span key={key}>{names[key] ?? key} · {count}</span>)}
          <span>覆盖 {stats.coveredDimensions.length} 个检索维度</span>
          {stats.timeSpan?.earliest && stats.timeSpan.latest && <span>{stats.timeSpan.earliest.slice(0,10)} 至 {stats.timeSpan.latest.slice(0,10)}</span>}
        </div>}
        {links.length > 6 && <input type="search" className="bg-black/15 border border-white/10 rounded-lg px-3 py-2 mb-2 w-full"
          aria-label="筛选来源" placeholder="按标题、域名或搜索引擎筛选" value={filter} onChange={e => setFilter(e.target.value)} />}
        <ul className="max-h-80 overflow-y-auto divide-y divide-white/5">
          {display.map((source, i) => <li key={source.url + i}>
            <a href={source.url} target="_blank" rel="noopener noreferrer" className="block py-2.5 hover:text-emerald-300 break-words">
              {source.title}<ExternalLink size={13} className="inline ml-1.5" />
              <span className="mt-1 block text-xs text-zinc-400">
                {new URL(source.url).hostname}
                {source.publishedAt && ` · ${source.publishedAt.slice(0, 10)}`}
                {source.sourceCount > 1 && ` · ${source.sourceCount} 个渠道收录`}
                {source.confidence === 'high' && ' · 高权重'}
              </span>
            </a>
          </li>)}
        </ul>
        {!display.length && <p className="text-sm text-zinc-400">未找到匹配的来源</p>}
        {sources.some(s => s.confidence) && <p className="mt-2 text-xs text-zinc-400">权重由域名和收录渠道估算，请打开原文核对具体结论。</p>}
      </div>}
    </section>
  );
}
