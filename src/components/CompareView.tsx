import { Columns2, Loader2 } from 'lucide-react';
import { useOmniVisionStore } from '@/store/omnivision';
import BentoGrid from './BentoGrid';
import SourcesPanel from './SourcesPanel';

export default function CompareView({ onTagClick }: { onTagClick?: (tag: string) => void }) {
  const text = useOmniVisionStore(s => s.compareSummary);
  const loading = useOmniVisionStore(s => s.compareSummaryLoading);
  const ready = useOmniVisionStore(s => s.phase === 'results');
  return <>
    {(loading || text) && <section className="rounded-xl border border-emerald-300/20 bg-emerald-400/[.04] px-5 py-4">
      <h2 className="flex gap-2 items-center text-emerald-300 text-sm font-semibold">
        <Columns2 size={16} />对比摘要{loading && <Loader2 size={16} className="animate-spin" />}
      </h2>
      <p className="mt-3 text-zinc-300 text-sm leading-7 whitespace-pre-wrap break-words">
        {text.split(/\*\*([^*]+)\*\*/g).map((part,i) => i % 2
          ? <strong key={i} className="text-white">{part}</strong> : part)}
      </p>
    </section>}
    {ready && <div className="grid gap-3 md:grid-cols-2 items-start"><SourcesPanel /><SourcesPanel secondary /></div>}
    <BentoGrid onTagClick={onTagClick} />
  </>;
}
