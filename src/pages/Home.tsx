import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useOmniVisionStore } from '@/store/omnivision';
import { useSSE } from '@/hooks/useSSE';
import { useKeyboardNav } from '@/hooks/useKeyboardNav';
import { ServiceContext, useService } from '@/hooks/useService';
import SearchBar from '@/components/SearchBar';
import HomeHeader from '@/components/HomeHeader';
import Discover from '@/components/Discover';
import PublicReferences from '@/components/PublicReferences';
import ArchiveDrawer from '@/components/ArchiveDrawer';
import { saveArchiveEntry } from '@/lib/archive';
import { detectCompare } from '@/lib/compare';
import { saveResultSnapshot, getResultSnapshot } from '@/lib/resultCache';
import { localDictCheck } from '@shared/riskDict';
import type { EntityType } from '@/types';
import './home.css';

const Results = lazy(() => import('@/components/Results'));

export default function Home() {
  const phase = useOmniVisionStore(s => s.phase);
  const query = useOmniVisionStore(s => s.query);
  const error = useOmniVisionStore(s => s.error);
  const setArchiveOpen = useOmniVisionStore(s => s.setArchiveOpen);
  const { start, startCompare, abort } = useSSE();
  const { service, retry } = useService();
  useKeyboardNav(abort);
  const [reference, setReference] = useState<{topic: string; id: number} | null>(null);
  const clearReferences = useCallback(() => setReference(null), []);
  const [resetCount, setResetCount] = useState(0);
  function findReferences(topic: string) {
    useOmniVisionStore.getState().setError(null);
    setReference(prev => ({ topic, id: (prev?.id ?? 0) + 1 }));
  }

  const openArchive = () => setArchiveOpen(true);
  const reset = () => {
    abort();
    setResetCount(n => n + 1);
    clearReferences();
    useOmniVisionStore.getState().reset();
    window.scrollTo(0, 0);
  };

  function submit(q: string, entityType?: EntityType | null, action: 'search' | 'revisit' | 'refresh' = 'search') {
    clearReferences();
    const state = useOmniVisionStore.getState();
    const compare = detectCompare(q);
    const subjects = compare.isCompare ? [compare.queryA, compare.queryB] : [q];
    abort();
    window.scrollTo(0, 0);
    for (const [i, subject] of subjects.entries()) {
      const check = localDictCheck(subject);
      if (check.blocked) {
        state.clearCards();
        state.setQuery(q);
        state.setBlockInfo({
          reason: check.reason, layer: 'frontend', query: subject,
          inCompare: compare.isCompare, compareSide: compare.isCompare ? (i ? 'B' : 'A') : undefined,
          timestamp: Date.now(),
        });
        state.setPhase('blocked');
        return;
      }
    }
    if (service.engine === 'offline') retry();
    if (compare.isCompare) {
      state.setQuery(q);
      void startCompare(compare.queryA, compare.queryB, action === 'refresh');
      return;
    }
    if (action === 'revisit') {
      const snapshot = getResultSnapshot(q, entityType ?? null);
      if (snapshot) {
        state.restoreSnapshot(snapshot);
        return;
      }
    }
    void start(q, entityType ?? undefined, action === 'refresh');
  }

  const revisit = (q: string, type: EntityType | null) => submit(q, type, 'revisit');

  useEffect(() => {
    document.title = phase === 'results' ? `${query} · 全知视界` : '全知视界 · OmniVision';
    return () => { document.title = '全知视界 · OmniVision'; };
  }, [phase, query]);

  // Subscribe to transitions, including searches that complete within a single React render.
  useEffect(() => useOmniVisionStore.subscribe((state, prev) => {
    if (state.phase !== 'results' || state.phase === prev.phase || !state.query) return;
    saveArchiveEntry({
      query: state.query,
      entityType: state.compareMode ? null : state.entityType,
      engineMode: state.engineMode ?? 'mock',
      timestamp: Date.now(),
    });
    if (state.compareMode || prev.phase !== 'searching') return;
    saveResultSnapshot({
      query: state.query, entityType: state.entityType, engineMode: state.engineMode,
      cacheStatus: state.cacheStatus, generatedAt: state.generatedAt,
      cards: state.cards, sources: state.sources, images: state.images, sourceStats: state.sourceStats,
    });
  }), []);

  const idle = phase === 'idle';
  const search = <SearchBar key={query + ':' + resetCount}
    viewingReferences={!!reference} clearReferences={clearReferences}
    onReferences={idle ? findReferences : undefined} active={!idle} demo={service.engine === 'mock'} onSubmit={submit} onCancel={abort} />;
  const notice = error && (
    <div role="alert" className="search-notice">
      <AlertCircle /><span>{error}</span>
      {idle && service.engine === 'mock' && !detectCompare(query).isCompare && <button onClick={() => findReferences(query)}>联网查资料</button>}
      <button onClick={() => useOmniVisionStore.getState().setError(null)} aria-label="关闭错误"><X /></button>
    </div>
  );

  return (
    <ServiceContext.Provider value={service}>
      <div className={`ov ${idle ? 'landing' : 'board'}`}>
        <HomeHeader reset={reset} archive={openArchive} retry={retry} />
        <main className="home-width">
          {idle ? <>
            <section className="hero">
              <div className="globe" aria-hidden><img src="/globe.svg" alt="" /></div>
              <div className="hero-copy">
                <div className="eyebrow"><span /> PANORAMIC INTELLIGENCE</div>
                <h1>全知<span>视界</span></h1>
                {service.modelUnavailable ? (
                  <div role="status" className="search-notice">
                    <AlertCircle /><span>模型暂不可用，仍可检索和对比示例。其他主题请选「公开资料」，提交关键词后可联网查原文并收藏。</span>
                  </div>
                ) : <p>一次检索，梳理时间线、关键数据与不同观点。</p>}
                {search}
                {notice}
                {service.engine === 'offline' && !error &&
                  <div role="alert" className="search-notice">检索服务未连接，请确认后端已启动。<button onClick={retry}>重试</button></div>}
              </div>
            </section>
            {reference && <PublicReferences key={reference.id} topic={reference.topic} close={clearReferences} />}
            <Discover search={submit} revisit={entry => revisit(entry.query, entry.entityType)} openArchive={openArchive} />
          </> : <>
            {search}
            {notice}
            <Suspense fallback={<p role="status" className="py-6 text-sm text-zinc-400">正在打开看板…</p>}>
              <Results submit={submit} revisit={revisit} reset={reset} />
            </Suspense>
          </>}
        </main>
        {idle && <footer className="home-width">
          <span>OmniVision <i /> 全知视界</span>
          <span>{service.engine === 'mock' && !reference ? '示例内容来自本地档案，非实时数据' : '重要信息请核对原始来源'}</span>
        </footer>}
        <ArchiveDrawer onSelect={revisit} />
      </div>
    </ServiceContext.Provider>
  );
}
