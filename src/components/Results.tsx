import { RefreshCw, ChevronLeft } from 'lucide-react';
import { useOmniVisionStore } from '@/store/omnivision';
import type { EntityType } from '@/types';
import ClarifyPanel from './ClarifyPanel';
import BentoGrid from './BentoGrid';
import Collect from './Collect';
import CompareView from './CompareView';
import Breadcrumb from './Breadcrumb';
import SourcesPanel from './SourcesPanel';
import ViewSwitcher from './ViewSwitcher';
import ExportButton from './ExportButton';
import StreamingIndicator from './StreamingIndicator';
import BlockedView from './BlockedView';

interface Props {
  submit: (query: string, entityType?: EntityType | null, action?: 'search' | 'refresh') => void;
  revisit: (query: string, entityType: EntityType | null) => void;
  reset: () => void;
}

export default function Results({ submit, revisit, reset }: Props) {
  const phase = useOmniVisionStore(s => s.phase);
  const query = useOmniVisionStore(s => s.query);
  const block = useOmniVisionStore(s => s.blockInfo);
  const engine = useOmniVisionStore(s => s.engineMode);
  const cache = useOmniVisionStore(s => s.cacheStatus);
  const generated = useOmniVisionStore(s => s.generatedAt);
  const compare = useOmniVisionStore(s => s.compareMode);
  const entity = useOmniVisionStore(s => s.entityType);
  const history = useOmniVisionStore(s => s.history);
  const fileNo = `OV-${(generated ?? history.at(-1)?.timestamp ?? Date.now()).toString(36).toUpperCase()}`;
  const tag = engine === 'live' ? (q: string) => submit(q) : undefined;

  return <div className="results-area">
    <div className="result-controls">
      <button className="report-action" onClick={reset}><ChevronLeft />首页</button>
      {phase === 'results' && <>
        <div className="result-meta">
          <b>{engine === 'mock' ? '本地示例 · 非实时' : '联网检索'}</b>
          {cache === 'snapshot' && ' · 本次会话快照'}
          {cache === 'cached' && ' · 服务器缓存'}
          {generated && ` · ${compare ? '较早生成于 ' : ''}${new Date(generated).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' })}`}
        </div>
        {engine === 'live' && <button className="report-action" onClick={() => submit(query, entity, 'refresh')}><RefreshCw />重新检索</button>}
        <Collect key={fileNo}/>
        <ExportButton fileNo={fileNo} />
      </>}
      {phase === 'searching' && <span role="status">{compare ? '正在对比两个主题…' : '正在检索…'}</span>}
    </div>
    {cache === 'stale' && <p role="alert" className="search-notice">检索未能更新，当前展示的是已过期的历史结果。请稍后重新检索。</p>}
    <Breadcrumb onNavigate={revisit} />
    <StreamingIndicator />
    {phase === 'clarifying' && <ClarifyPanel onPick={opt => submit(opt.searchQuery ?? query, opt.entityType)} />}
    {phase === 'results' && <ViewSwitcher />}
    {phase === 'results' && !compare && <SourcesPanel key={`sources-${query}`} />}
    {(phase === 'searching' || phase === 'results') && (
      compare ? <CompareView key={query} onTagClick={tag} /> : <BentoGrid key={query} onTagClick={tag} />
    )}
    {phase === 'blocked' && block && (
      <BlockedView {...block} onRetry={() => useOmniVisionStore.getState().cancelSearch()}
        onHome={reset} onArchive={() => useOmniVisionStore.getState().setArchiveOpen(true)} />
    )}
  </div>;
}
