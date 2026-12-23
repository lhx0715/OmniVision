import { useEffect, useRef, useState } from 'react';
import { ExternalLink, LoaderCircle, X } from 'lucide-react';
import Collect from './Collect';
import { isWebLink } from '@/lib/utils';

interface Reference {
  title: string;
  url: string;
  source: string;
  snippet: string;
}

function publisher(link: string) {
  const host = new URL(link).hostname;
  if (host === 'zh.wikipedia.org') return '维基百科（中文）';
  if (host === 'en.wikipedia.org') return '维基百科（英文）';
  return host;
}

export default function PublicReferences({ topic, close }: { topic: string; close: () => void }) {
  const [items, setItems] = useState<Reference[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let disposed = false;
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close();
    }
    window.addEventListener('keydown', escape);
    setItems(null);
    setError('');
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'nearest' });
    async function load() {
      try {
        const params = new URLSearchParams({q: topic});
        const response = await fetch('/api/search/references?' + params, { signal: controller.signal, cache: 'no-store' });
        const body = await response.json();
        if (disposed) return;
        if (!response.ok || !body.success) setError(body.error || '查询失败，请稍后重试。');
        else setItems(body.sources.filter((item: Reference) => isWebLink(item.url)));
      } catch {
        if (!disposed) setError(controller.signal.aborted ? '请求超时，请重试。' : '资料服务暂时不可用，请稍后重试。');
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => {
      disposed = true;
      clearTimeout(timeout);
      controller.abort();
      window.removeEventListener('keydown', escape);
    };
  }, [topic, close, attempt]);

  return <section className="public-results">
    <div className="section-heading">
      <h2 ref={heading} tabIndex={-1} className="min-w-0 truncate font-semibold text-lg outline-none">公开资料 · {topic}</h2>
      <button className="shrink-0" onClick={close}><X />{!items && !error ? '停止' : '关闭'}</button>
    </div>
    <div role="status">
      {error ? <div className="search-notice">{error}<button onClick={() => setAttempt(a => a + 1)}>重试</button></div>
        : !items ? <p className="flex gap-2 text-zinc-400 text-sm"><LoaderCircle size={18} className="animate-spin" />正在查找公开资料…</p>
        : !items.length && <p className="text-sm text-zinc-400">没有匹配资料。请尝试更短的名称或英文关键词。</p>}
    </div>
    <div className="grid gap-3 md:grid-cols-2">
      {items?.map(item => <div key={item.url} className="min-w-0"><a className="block p-5 border border-white/10 bg-white/[.025] rounded-xl hover:border-emerald-300/50"
        href={item.url} target="_blank" rel="noreferrer">
        <h3 className="text-emerald-300 font-semibold">{item.title}<ExternalLink className="inline ml-2" size={15} /></h3>
        <p className="my-2 text-sm leading-relaxed text-zinc-300 line-clamp-4">{item.snippet}</p>
        <span className="text-xs text-zinc-400">{publisher(item.url)}</span>
      </a><div className="flex flex-wrap gap-2 mt-2"><Collect reference={item} /><a className="report-action" href={'/studio/import?topic='+encodeURIComponent(item.url)}>导入全文</a></div></div>)}
    </div>
  </section>;
}
