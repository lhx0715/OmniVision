import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { Globe2, ArrowRight, ArrowRightLeft, Columns2, ScanSearch, Search, Square, X } from 'lucide-react';
import { useOmniVisionStore } from '@/store/omnivision';
import { detectCompare } from '@/lib/compare';
import { DEMO_TOPICS } from '@shared/demo';

interface SearchBarProps {
  active: boolean;
  demo: boolean;
  onSubmit: (query: string) => void;
  onCancel: () => void;
  onReferences?: (query: string) => void;
  viewingReferences?: boolean;
  clearReferences?: () => void;
}

export default function SearchBar({ active, demo, onSubmit, onCancel, onReferences, viewingReferences, clearReferences }: SearchBarProps) {
  const query = useOmniVisionStore((s) => s.query);
  const searching = useOmniVisionStore((s) => s.phase === 'searching');
  const initial = detectCompare(query);
  const [compare, setCompare] = useState(initial.isCompare);
  const [online, setOnline] = useState(false);
  const reference = !!onReferences && (online || viewingReferences);
  const [left, setLeft] = useState(initial.isCompare ? initial.queryA : query);
  const [right, setRight] = useState(initial.queryB);
  const input = useRef<HTMLInputElement>(null);
  const secondary = useRef<HTMLInputElement>(null);
  const a = left.trim();
  const b = right.trim();
  const valid = a && (!compare || (b && a.toLowerCase() !== b.toLowerCase()));

  function submit(e: FormEvent) {
    e.preventDefault();
    if (reference && a) return onReferences(a);
    if (valid && !searching) onSubmit(compare ? `${a} vs ${b}` : a);
  }

  function mode(next: boolean) {
    setOnline(false);
    clearReferences?.();
    const split = detectCompare(left);
    if (next && split.isCompare) {
      setLeft(split.queryA);
      setRight(split.queryB);
    }
    // 第二个输入框只在对比模式下挂载。切换时立即完成聚焦，避免下一帧抢走用户已切换的焦点。
    flushSync(() => setCompare(next));
    (next && a ? secondary : input).current?.focus();
  }

  const choices = demo && compare ? 'demo-topics' : undefined;
  return (
    <form role="search" className={`query-form ${active ? 'compact' : ''}`} onSubmit={submit}>
      <div className="query-modes" role="group" aria-label="检索模式">
        <button type="button" aria-pressed={!compare && !reference} onClick={() => mode(false)}><ScanSearch />全景检索</button>
        <button type="button" aria-pressed={compare} onClick={() => mode(true)}><Columns2 />双项对比</button>
        {onReferences && <button type="button" aria-pressed={!!reference} onClick={() => {
          setOnline(true);
          setCompare(false);
          input.current?.focus();
        }}><Globe2 />公开资料</button>}
      </div>
      <div className="query-shell">
        <Search className="query-icon" aria-hidden />
        <input ref={input} aria-label="搜索查询" enterKeyHint="search" autoComplete="off"
          placeholder={reference ? '输入要查找的关键词…' : compare ? '第一个主题' : '搜索人物、事件或产品…'}
          maxLength={200} value={left} list={choices} onChange={e => setLeft(e.target.value)}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing && e.key === 'Enter') e.preventDefault();
            else if (compare && e.key === 'Enter' && !b) { e.preventDefault(); secondary.current?.focus(); }
          }} />
        {compare ? <>
          <button className="query-swap" type="button" title="交换顺序" aria-label="交换顺序" onClick={() => { setLeft(right); setRight(left); }}><ArrowRightLeft /></button>
          <input ref={secondary} aria-label="对比查询" placeholder="第二个主题" enterKeyHint="search"
            maxLength={200} value={right} list={choices} autoComplete="off" onChange={e => setRight(e.target.value)}
            onKeyDown={e => { if (e.nativeEvent.isComposing && e.key === 'Enter') e.preventDefault(); }} />
          {choices && <datalist id={choices}>{DEMO_TOPICS.map(t => <option key={t} value={t} />)}</datalist>}
        </> : left ? (
          <button type="button" className="query-clear" aria-label="清空输入" onClick={() => { setLeft(''); input.current?.focus(); }}><X /></button>
        ) : <kbd>/</kbd>}
        {searching ?
          <button type="button" className="query-action cancel" onClick={onCancel} aria-label="停止检索"><Square />停止</button> :
          <button className="query-action" type="submit" disabled={!valid} aria-label="提交搜索">{compare ? '对比' : '检索'}<ArrowRight /></button>}
      </div>
      {compare && a && a.toLowerCase() === b.toLowerCase() && <p className="mt-2 text-sm text-amber-300" role="alert">请选择两个不同的主题</p>}
      {reference && <p className="mt-4 text-xs text-zinc-400 leading-relaxed">联网查找百科和公开网页，仅展示原文摘要，不调用大模型。</p>}
      {!active && !reference && (
        <div className="query-examples">
          <span>{demo ? '试一试' : '示例'}</span>
          {(compare ? ['马斯克 vs 乔布斯', '比特币 vs iPhone'] : ['乔布斯', 'iPhone', '马斯克 vs 乔布斯']).map(example =>
            <button key={example} type="button" onClick={() => onSubmit(example)}>{example}</button>)}
        </div>
      )}
    </form>
  );
}
