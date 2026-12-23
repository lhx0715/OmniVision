import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, ExternalLink, Globe2, LoaderCircle, X } from 'lucide-react';
import { isWebLink } from '@/lib/utils';
import { atlasKey, renameInAtlas, type AtlasGraph, type AtlasMention } from './atlasModel';
import type { Draft, Source, WorkProps } from './types';

export type EditorAction = {
  kind: 'rename' | 'link' | 'node' | 'discover';
  from?: string;
  to?: string;
  mention?: AtlasMention;
  source?: Source;
  folder?: string;
};

interface EditorProps {
  work: WorkProps;
  graph: AtlasGraph;
  action: EditorAction;
  close: () => void;
  saved: (name: string) => void;
  replace: (next: EditorAction) => void;
}

function Discover({action, replace, work, close}: EditorProps) {
  const [query, setQuery] = useState(action.from!.slice(0,200));
  const [results, setResults] = useState<Source[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function lookup(e: FormEvent) {
    e.preventDefault();
    if (!query.trim() || busy) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setResults(null);
    setError('');
    try {
      const response = await fetch('/api/search/references?' + new URLSearchParams({q:query.trim()}), {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(16000)]), cache:'no-store',
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.sources)) throw new Error(data.error || '暂时无法获取公开资料。');
      if (!controller.signal.aborted) setResults(data.sources.filter((s:Source) => s.title && isWebLink(s.url)));
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error && err.name === 'Error' ? err.message : '资料服务暂时不可用，请重试。');
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return <>
    <form className="atlas-form" onSubmit={lookup}>
      <label>查找「{action.from}」的关联资料
        <input aria-label="公开检索词" value={query} maxLength={200} onChange={e => setQuery(e.target.value)} disabled={busy}/>
      </label>
      <p>仅在点击「联网查找」后将框内的查询词发给公开资料源。预览后可修改节点和关系，确认前不会入库。</p>
      <div className="atlas-form-actions">
        <button type="button" onClick={() => {close(); work.research(action.from!);}}>转到研究助手</button>
        <button type="submit" className="primary" disabled={busy || !query.trim()}>
          {busy ? <LoaderCircle className="animate-spin"/> : <Globe2/>}{busy ? '正在查找' : '联网查找'}
        </button>
      </div>
    </form>
    {error && <p role="alert">{error}</p>}
    {!busy && results?.length === 0 && <p role="status">没有找到匹配资料，请试试加上行业或人物名称。</p>}
    {results?.map(source => <section className="atlas-candidate" key={source.url}>
      <a href={source.url} target="_blank" rel="noreferrer">{source.title} <ExternalLink/></a>
      <p>{source.snippet}</p>
      <button type="button" onClick={() => replace({...action, kind:'link', source,
        to:atlasKey(source.title) === atlasKey(action.from!) ? '' : source.title.slice(0,255)})}>编辑并预览关系 <ArrowRight/></button>
    </section>)}
  </>;
}

function EditForm({action, graph, work, saved, close}: EditorProps) {
  const mention = action.mention;
  const source = action.source;
  const current = mention?.doc.relations[mention.index];
  const [name, setName] = useState(action.kind === 'rename' && action.to ? action.to : action.from ?? current?.from ?? '');
  const [target, setTarget] = useState(action.to ?? current?.to ?? '');
  const [label, setLabel] = useState(current?.relation ?? (source ? '相关资料' : ''));
  const [description, setDescription] = useState(current?.evidence ?? source?.snippet ?? '');
  const [folder, setFolder] = useState(action.folder ?? '');
  const [url, setUrl] = useState(current?.url ?? source?.url ?? '');
  const [date, setDate] = useState(current?.date ?? '');
  const [inferred, setInferred] = useState(current?.inferred ?? false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [deleting,setDeleting] = useState(false);
  const rename = action.kind === 'rename';
  const link = action.kind === 'link';
  const merge = rename && atlasKey(action.from!) !== atlasKey(name) && graph.nodes.has(atlasKey(name));
  const plan = useMemo(() => rename ? renameInAtlas(work.docs, action.from!, name) : null, [work.docs, rename, action.from, name]);
  const names = useMemo(() => [...graph.nodes.values()].map(n => n.name).slice(0,1000), [graph]);
  const folders = useMemo(() => [...new Set(work.docs.map(doc => doc.folder).filter(Boolean))], [work.docs]);
  const fact = { from:name.trim(), to:target.trim(), relation:label.trim(), evidence:description.trim(), date:date.trim(), inferred, url:url.trim() };

  function validate() {
    if (!fact.from) return '请填写节点名称。';
    if (link && (!fact.to || !fact.relation)) return '请填写关系和目标节点。';
    if (link && atlasKey(fact.from) === atlasKey(fact.to)) return '两个节点名称相同，请换一个目标节点。';
    if (fact.url && !isWebLink(fact.url)) return '请填写有效的 HTTP 或 HTTPS 链接。';
    if (rename && fact.from === action.from) return '请修改节点名称。';
    if (mention && work.docs.find(d => d.id === mention.doc.id)?.updatedAt !== mention.doc.updatedAt)
      return '原资料已变化，关闭后请重新选择关系。';
    return '';
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const issue = validate();
    if (issue) return setError(issue);
    setError('');
    setBusy(true);
    try {
      if (rename) {
        if (!plan?.changes.length) throw new Error('该节点已不存在，请重新打开图谱。');
        await work.bulkEdit(plan.changes);
        work.notify(merge ? '已合并节点' : '已更新节点名称');
      } else if (mention) {
        const relations = [...mention.doc.relations];
        if (deleting) relations.splice(mention.index,1);
        else relations[mention.index] = fact;
        await work.edit(mention.doc.id, {relations});
        work.notify(deleting ? '已移除此资料中的关系' : '关系已更新');
      } else {
        const title = link ? [fact.from, fact.relation, fact.to].join(' · ') : fact.from;
        const draft: Draft = {
          title:title.slice(0,500), text:[title, fact.date, fact.evidence, fact.url].filter(Boolean).join('\n\n'),
          kind:source ? 'web' : 'note', folder,
          entities:link ? [fact.from,fact.to] : [fact.from],
          relations:link ? [fact] : [],
          sources:fact.url ? [source?.url === fact.url ? source : {title:fact.url.slice(0,500),url:fact.url}] : [],
        };
        const existing = await work.add(draft);
        if (work.docs.some(doc => doc.id === existing.id)) {
          work.notify('已有相同资料，已保留原记录');
        }
      }
      saved(deleting ? '' : link ? fact.to : fact.from);
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新失败，请稍后再试。');
    } finally {
      setBusy(false);
    }
  }
  const primary = rename ? merge ? '合并节点' : '更新名称' : mention ? '保存关系' : '确认入库';
  return <form className="atlas-form" onSubmit={submit}>
    {source && <a href={source.url} target="_blank" rel="noreferrer">查看原文 · {source.title} <ExternalLink/></a>}
    {mention && <p>修改「{mention.doc.title}」保存的关系，保留原文和原始来源。</p>}
    {rename && <p>将「{action.from}」在整个本地知识库中的图谱标注统一更名，保留原文和资料标题。</p>}
    <label>{link ? '起点' : rename ? '新名称或已有节点' : '名称'}
      <input value={name} required list="atlas-names" maxLength={255} placeholder="节点名称" onChange={e => setName(e.target.value)}/>
    </label>
    <datalist id="atlas-names">{names.map(n => <option value={n} key={n}/>)}</datalist>
    {rename && <p role="status">{merge ? '将合并到已有节点。' : ''}涉及 {plan?.changes.length} 份资料。
      {plan?.loops ? '合并后起点和终点相同的 '+plan.loops+' 条关系将移除。' : ''}</p>}
    {merge && <label className="atlas-check"><input required type="checkbox" key={name}/>已核对，它们是同一个实体</label>}
    {link && <>
      <label>关系
        <input value={label} required maxLength={100} list="atlas-verbs" placeholder="例如 创立、供应、导致" onChange={e => setLabel(e.target.value)}/>
        <datalist id="atlas-verbs">{['创立','合作','研发','供应','投资','导致','影响','依赖','反驳','相关资料'].map(l => <option key={l} value={l}/>)}</datalist>
      </label>
      <label>终点
        <input value={target} required maxLength={255} list="atlas-names" placeholder="目标节点名称" onChange={e => setTarget(e.target.value)}/>
      </label>
      <div className="atlas-preview"><span>{name || '起点'}</span><span>→ {label || '关系'} →</span><span>{target || '终点'}</span></div>
      <label>发生时间（可选）
        <input value={date} maxLength={100} placeholder="年份或日期，可用于时间回放" onChange={e => setDate(e.target.value)}/>
      </label>
      <label className="atlas-check"><input type="checkbox" checked={inferred} onChange={e=>setInferred(e.target.checked)}/>标为推断，仍待验证</label>
    </>}
    {!rename && <>
      <label>{link ? '依据或说明' : '节点笔记'}（可选）
        <textarea rows={3} maxLength={5000} value={description} onChange={e=>setDescription(e.target.value)}/>
      </label>
      <label>来源网址（可选）
        <input value={url} maxLength={4096} onChange={e=>setUrl(e.target.value)} placeholder="https://"/>
      </label>
      {!mention && <label>专题（可选）
        <input value={folder} maxLength={100} onChange={e=>setFolder(e.target.value)} list="atlas-folders" placeholder="输入或选择已有专题"/>
        <datalist id="atlas-folders">{folders.map(f => <option key={f} value={f}/>)}</datalist>
      </label>}
    </>}
    {error && <p role="alert">{error}</p>}
    {mention && <button type="button" className="danger" onClick={()=>setDeleting(v=>!v)}>
      {deleting ? '保留关系' : '移除这条关系'}
    </button>}
    <div className="atlas-form-actions">
      <button type="button" onClick={close} disabled={busy}>取消</button>
      <button type="submit" className={deleting ? 'danger' : 'primary'} disabled={busy}>
        {busy ? '保存中…' : deleting ? '确认移除' : primary}
      </button>
    </div>
  </form>;
}

export default function AtlasEditor(props: EditorProps) {
  const modal = useRef<HTMLDialogElement>(null);
  const {kind, mention} = props.action;
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const titles = {rename:'更名与合并', link:mention ? '编辑关系' : '新增关系', node:'新增节点', discover:'拓展知识'};
  return <dialog ref={modal} className="atlas-dialog" aria-label={titles[kind]} onCancel={props.close}
    onClick={e => {if (e.target === modal.current) props.close();}}>
    <div>
      <header><h3>{titles[kind]}</h3><button aria-label="关闭编辑" onClick={props.close}><X/></button></header>
      {kind === 'discover' ? <Discover {...props}/> : <EditForm {...props}/>}
    </div>
  </dialog>;
}
