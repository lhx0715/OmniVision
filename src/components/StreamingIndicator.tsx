import { LoaderCircle } from 'lucide-react';
import { useOmniVisionStore } from '@/store/omnivision';

export default function StreamingIndicator() {
  const phase = useOmniVisionStore(s => s.phase);
  const timeline = useOmniVisionStore(s => s.agentTimeline);
  const progress = useOmniVisionStore(s => s.agentProgress);
  if (phase !== 'searching' || !progress) return null;
  return (
    <details className="rounded-xl border border-emerald-400/20 px-4 py-3 text-sm bg-emerald-300/[.025]">
      <summary className="cursor-pointer text-emerald-300">
        <LoaderCircle size={15} className="inline animate-spin mr-2" />
        <span role="status">{progress.thought || '正在整理资料…'}</span>
        {!!progress.sourcesCount && <span className="ml-2 text-zinc-400">已收集 {progress.sourcesCount} 条资料</span>}
      </summary>
      <ol className="mt-3 space-y-3 text-zinc-300 text-[13px]">
        {timeline.map(step => <li key={step.id}>
          <span className="text-zinc-400">第 {step.step} 轮 · </span>{step.thought}
          {step.searchQuery && <span className="ml-2 break-words">{step.searchQuery}</span>}
          {step.newSources?.map((source,i) => <p className="ml-5 mt-1 truncate text-zinc-400" key={i}>{source.title}</p>)}
        </li>)}
      </ol>
    </details>
  );
}
