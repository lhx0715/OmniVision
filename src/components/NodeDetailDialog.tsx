import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Loader2, Network, ExternalLink } from 'lucide-react';
import { authFetch } from '@/store/auth';
import { isWebLink } from '@/lib/utils';
import { postSse, streamError } from '@/lib/postSse';
import type { IntelCard, ClarifyOption, IntelSource } from '@shared/types';
import ReportCard from './ReportCard';

interface Props {
  label: string;
  entityType: string | null;
  onClose: () => void;
}

interface ResultEvent extends Partial<IntelCard> {
  done?: boolean;
  engine?: 'live' | 'mock';
  cached?: boolean;
  stale?: boolean;
  blocked?: boolean;
  reason?: string;
  needsClarify?: boolean;
  options?: ClarifyOption[];
  sources?: IntelSource[];
}

interface Result {
  loading: boolean;
  cards: IntelCard[];
  sources: IntelSource[];
  options: ClarifyOption[];
  note?: string;
  error?: string;
  blocked?: boolean;
}

const initial: Result = {loading: true, cards: [], sources: [], options: []};

export default function NodeDetailDialog({ label, entityType, onClose }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const [request, setRequest] = useState({
    query: label,
    entityType: ['HUMAN','ITEM','EVENT'].includes(entityType) ? entityType : undefined,
  });
  const [result, setResult] = useState<Result>(initial);

  useEffect(() => {
    const el = modal.current;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setResult(initial);
    let count = 0;
    let demo = false;
    void postSse<ResultEvent>('/api/search', request, controller.signal, event => {
      if (event.blocked) {
        setResult({ ...initial, loading: false, blocked: true, error: event.reason || '当前内容无法检索' });
        return true;
      }
      if (event.needsClarify) {
        if (!event.options?.length) throw new Error('请使用更具体的名称重试');
        setResult({ ...initial, loading: false, options: event.options });
        return true;
      }
      if (event.engine) demo = event.engine === 'mock';
      if (event.sources) {
        const sources = event.sources.filter(source => isWebLink(source.url));
        setResult(s => ({ ...s, sources }));
      }
      if (event.cardType && event.payload) {
        const card = { cardType: event.cardType, payload: event.payload };
        count++;
        setResult(s => ({ ...s, cards: [...s.cards, card] }));
      }
      if (event.done) {
        if (!count) throw new Error('未收到可用的卡片');
        const note = demo ? '本地示例 · 非实时' : event.stale ? '更新失败 · 历史结果已过期'
          : event.cached ? '服务器缓存' : '联网检索';
        setResult(s => ({ ...s, loading: false, note }));
      }
    }, 60000, authFetch).catch(error => {
      if (!controller.signal.aborted) setResult({ ...initial, loading: false, error: streamError(error) });
    });
    return () => controller.abort();
  }, [request]);

  function explore() {
    const params = new URLSearchParams({ seedLabel: request.query, from: 'graph_node' });
    if (request.entityType) params.set('seedType', request.entityType);
    onClose();
    navigate('/explore?' + params);
  }

  return (
    <dialog ref={modal} onCancel={onClose} onClick={e => { if (e.target === modal.current) onClose(); }}
      aria-label="节点检索详情"
      className="m-auto w-[94vw] max-w-3xl rounded-2xl border border-white/15 bg-[#080f15] text-zinc-100 backdrop:bg-black/80">
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex items-center gap-3 border-b border-white/10 p-4">
          <div className="min-w-0 mr-auto">
            <h2 className="text-lg font-semibold truncate">{request.query}</h2>
            {result.note && <p className="text-xs text-zinc-400 mt-1">{result.note}</p>}
          </div>
          <button className="flex items-center gap-2 shrink-0 text-violet-300 text-sm" onClick={explore}>
            <Network size={16}/>探索
          </button>
          <button onClick={onClose} aria-label="关闭节点检索" className="p-2"><X size={18}/></button>
        </header>
        <div className="overflow-y-auto overscroll-contain p-4 space-y-4 [overflow-wrap:anywhere]">
          {result.error && <div role="alert" className="text-sm text-amber-200 p-3">
            {result.error}
            {!result.blocked && <button className="block mt-4 text-emerald-300" onClick={() => setRequest({...request})}>重新检索</button>}
          </div>}
          {!!result.options.length && <section className="space-y-3">
            <h3>请选择要检索的含义</h3>
            {result.options.map((option, i) => <button key={i}
              onClick={() => setRequest({ query: option.searchQuery ?? request.query, entityType: option.entityType })}
              className="block text-emerald-300">{option.label}</button>)}
          </section>}
          {!!result.sources.length && <details className="text-sm">
            <summary className="cursor-pointer">参考来源 · {result.sources.length}</summary>
            {result.sources.map((source, i) => <a key={i} href={source.url} target="_blank" rel="noopener noreferrer"
              className="flex items-center gap-2 text-emerald-300 py-2 hover:underline">
              <ExternalLink className="shrink-0" size={14} />{source.title || source.url}
            </a>)}
          </details>}
          {result.cards.map(card => <div key={card.cardType}><ReportCard type={card.cardType} data={card.payload} /></div>)}
          {result.loading && <p role="status" className="flex items-center gap-3 p-6 text-sm text-zinc-300">
            <Loader2 size={18} className="animate-spin"/>正在检索…
          </p>}
        </div>
      </div>
    </dialog>
  );
}
