import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight, Bell, ChevronRight, CircleDot, Download, ExternalLink, FileText, Focus, GitBranch, Group,
  History, MessagesSquare, Network, Pause, Pencil, Play, Plus, Route, Search, Telescope, Waypoints, X,
} from 'lucide-react';
import { isWebLink } from '@/lib/utils';
import {
  aliasHints, atlasKey, atlasPath, atlasWindow, buildAtlas, clusterAtlas, localAtlas, neighbor,
  relationYear, serializeAtlas, type AtlasEdge, type AtlasNode,
} from './atlasModel';
import { downloadAtlas, palette, type AtlasMode } from './atlasLayout';
import AtlasEditor, { type EditorAction } from './atlasEditor';
import AtlasCanvas from './atlasCanvas';
import type { WorkProps } from './types';
import './atlas.css';

const views = [
  ['all','全局',Network], ['local','局部',Focus], ['path','路径',Route],
  ['time','时间',History], ['cause','因果',GitBranch], ['cluster','聚类',Group],
] as const;

const names: Record<AtlasMode,string> = {
  all:'全部知识', local:'邻近关系', time:'时间回放', path:'最短路径', cause:'因果与影响', cluster:'主题社群',
};

const rank = (a: AtlasNode, b: AtlasNode) => b.edges.length - a.edges.length || b.docs.length - a.docs.length;
const emptyGraph = {nodes:new Map<string, AtlasNode>(), edges:[] as AtlasEdge[]};

function Evidence({ edge, work, edit }: {edge: AtlasEdge; work: WorkProps; edit: (action: EditorAction) => void}) {
  const [limit, setLimit] = useState(10);
  return <>
    <h4>关联依据 · {edge.mentions.length}</h4>
    {edge.co && <p>同篇资料中同时出现，仅作阅读线索。</p>}
    {edge.inferred && <p>这条关系来自推断，建议核对原文。</p>}
    {edge.mentions.slice(0,limit).map(mention => {
      const {doc,index} = mention;
      const fact = doc.relations[index];
      const url = fact?.url;
      const text = fact?.evidence || doc.summary || doc.text;
      return <section className="atlas-cite" key={JSON.stringify([doc.id,index])}>
        <button className="atlas-doc" onClick={() => work.open(doc.id)}><FileText/>{doc.title}<ArrowUpRight/></button>
        {fact?.date && <time>{fact.date}</time>}
        {text && <details>
          <summary>{fact?.evidence ? '显示证据全文' : '显示资料摘要'}</summary>
          <p>{text.slice(0,5000)}</p>
        </details>}
        <p className="atlas-excerpt">{text.slice(0,360)}</p>
        {url && isWebLink(url) && <a target="_blank" rel="noreferrer" href={url}>关系来源 <ExternalLink/></a>}
        {!!doc.sources.length && <details>
          <summary>资料参考链接 · {doc.sources.length}</summary>
          {doc.sources.map((s,i) => isWebLink(s.url) && <a target="_blank" rel="noreferrer" href={s.url} key={i}>{s.title} <ExternalLink/></a>)}
        </details>}
        {!edge.co && <button className="atlas-text" onClick={() => edit({kind:'link',mention})}><Pencil/>编辑关系</button>}
      </section>;
    })}
    {limit < edge.mentions.length && <button className="atlas-text" onClick={()=>setLimit(limit+10)}>更多依据</button>}
  </>;
}

export default function Atlas(work: WorkProps) {
  const {docs,topic} = work;
  const [mode, setMode] = useState<AtlasMode>(topic ? 'local' : 'all');
  const [folder,setFolder] = useState<string | undefined>();
  const [query,setQuery] = useState('');
  const [focus,setFocus] = useState(atlasKey(topic || ''));
  const [edgeId,setEdgeId] = useState('');
  const [center,setCenter] = useState<{id:string}|null>(null);
  const [seed,setSeed] = useState(atlasKey(topic || ''));
  const [depth,setDepth] = useState(1);
  const [explicit,setExplicit] = useState(false);
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const [directed,setDirected] = useState(false);
  const [clock,setClock] = useState<'collection'|'event'>('collection');
  const [step,setStep] = useState<number|null>(null);
  const [playing,setPlaying] = useState(false);
  const [editor,setEditor] = useState<EditorAction | null>(null);
  const [limit,setLimit] = useState(12);
  const [cluster,setCluster] = useState('');
  const sidebar = useRef<HTMLElement>(null);

  const folders = useMemo(() => [...new Set(docs.map(doc => doc.folder))].sort(),[docs]);
  const scope = folder !== undefined && folders.includes(folder) ? folder : undefined;
  const global = useMemo(() => buildAtlas(docs),[docs]);
  const selectedDocs = useMemo(() => docs.filter(d => scope === undefined || d.folder === scope)
    .sort((a,b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)), [scope,docs]);
  const years = useMemo(() => Array.from(new Set(selectedDocs.flatMap(d => d.relations.map(relationYear))
    .filter(y => y !== null))).sort((a,b)=>a-b), [selectedDocs]);
  const dated = years.length > 0 && clock === 'event';
  const total = dated ? years.length : selectedDocs.length;
  const at = step == null ? total : Math.min(step,total);
  const time = mode === 'time';
  const count = time && !dated ? at : undefined;
  const maxYear = time && dated ? years[at-1] : undefined;
  const causal = mode === 'cause';
  const graph = useMemo(() => !explicit && !causal && count === undefined && maxYear === undefined && scope === undefined
    ? global : buildAtlas(selectedDocs,{count, maxYear, causal, explicit}), [selectedDocs, global, count, maxYear, causal, explicit, scope]);
  const leaders = useMemo(() => [...graph.nodes.values()].sort(rank), [graph]);
  const anchor = graph.nodes.get(seed) ?? leaders[0];
  const start = atlasKey(from);
  const end = atlasKey(to);
  const ready = mode === 'path' && !!start && !!end;
  const path = useMemo(() => ready ? atlasPath(graph,start,end,directed) : null, [graph,start,end,directed,ready]);
  const groups = useMemo(() => clusterAtlas(graph), [graph]);
  const zones = useMemo(() => new Map(groups.flatMap((members,i) => members.map(n => [n.id,i] as const))),[groups]);
  const activeGroup = mode === 'cluster' ? groups.find(group => group[0].id === cluster) : undefined;
  const current = useMemo(() => {
    if (ready) return path ? {nodes:new Map(path.ids.map(id => [id,graph.nodes.get(id)!])),edges:path.edges} : emptyGraph;
    if (mode === 'local' && anchor) return localAtlas(graph,anchor.id,depth);
    if (activeGroup) {
      const nodes = new Map(activeGroup.map(n => [n.id,n]));
      return {nodes,edges:graph.edges.filter(e => nodes.has(e.from) && nodes.has(e.to))};
    }
    return graph;
  }, [graph,mode,depth,anchor,path,ready,activeGroup]);
  const edge = useMemo(() => current.edges.find(e => e.id === edgeId),[edgeId,current]);
  const node = edge ? null : current.nodes.get(focus);
  const cap = current.nodes.size > 150 || current.edges.length > 450;
  const preferred = !path && cap && node ? node.id : '';
  const pinEdge = cap && edge ? edge.id : '';
  const visible = useMemo(() => cap ? atlasWindow(current, preferred ? [preferred] : [], pinEdge) : current,
    [current,cap,preferred,pinEdge]);
  const matches = useMemo(() => {
    const q = atlasKey(query);
    return q ? leaders.filter(n => n.id.includes(q)).sort((a,b) => Number(b.id === q)-Number(a.id === q)).slice(0,10) : [];
  }, [leaders,query]);
  const suggestions = useMemo(() => aliasHints(graph),[graph]);
  const adjacent = useMemo(() => node ? current.edges.filter(e => e.from === node.id || e.to === node.id) : [],[current,node]);

  useEffect(() => {
    if (!playing || !time) return;
    if (at >= total) { setPlaying(false); return; }
    const timer = setTimeout(()=>setStep(at+1), 1100);
    return () => clearTimeout(timer);
  }, [at,total,playing,time]);
  useEffect(() => {
    if (!topic) return;
    setSeed(atlasKey(topic)); setFocus(atlasKey(topic)); setMode('local');
    setFolder(undefined); setEdgeId('');
  },[topic]);
  useEffect(() => {
    setLimit(12);
    if (sidebar.current) sidebar.current.scrollTop = 0;
  },[focus, edgeId, mode]);

  function clear() {
    setCenter(null); setEdgeId(''); setFocus(''); setQuery('');
  }
  function switchMode(next: AtlasMode) {
    if (next === 'local') setSeed(node?.id ?? anchor?.id ?? '');
    if (next === 'path') {
      setFrom(node?.name ?? anchor?.name ?? '');
      setTo('');
    }
    setMode(next); clear(); setCluster(''); setStep(null); setPlaying(false);
  }
  function inspect(id:string, expand = false) {
    const n = graph.nodes.get(id);
    if (!n) return;
    setQuery(''); setEdgeId(''); setFocus(id);
    if (mode === 'path' && !ready) {
      if (from && start !== id) setTo(n.name);
      else setFrom(n.name);
    }
    if (expand) setEditor({kind:'discover',from:n.name,folder:scope});
  }
  function locate(id:string) {
    if (!current.nodes.has(id) && mode === 'path' && ready) switchMode('all');
    if (mode === 'cluster' && !current.nodes.has(id)) setCluster('');
    if (mode === 'local') setSeed(id);
    if (mode !== 'path' || ready) setCenter({id});
    inspect(id);
  }
  function selectEdge(id:string) {
    setEdgeId(id); setFocus(''); setQuery('');
  }
  function create(kind:'node'|'link') {
    setEditor({kind, folder:scope, from:node?.name});
  }
  function onSaved(name:string) {
    setEditor(null); switchMode('all'); setFolder(undefined); setExplicit(false);
    if (name) setFocus(atlasKey(name));
  }
  const nodeName = (id:string) => graph.nodes.get(id)?.name ?? id;
  const pathMessage = ready && !path ? graph.nodes.has(start) && graph.nodes.has(end)
    ? '没有找到连通路径，试试切换方向或筛选条件。' : '请选择图谱中已有的节点。' : '';
  const noData = !docs.length ? '添加资料或新建一个节点，开始构建你的知识图谱。'
    : causal ? '未发现描述因果或影响的关系。可以添加有依据的「导致」或「推动」等关系。'
    : '当前视图没有可展示的节点，请修改筛选条件。';

  return <div className="ov-atlas" onKeyDown={e=>{if (e.key === 'Escape' && !editor) clear();}}>
    <div className="atlas-top">
      <div className="atlas-modes" role="group" aria-label="图谱视图">
        {views.map(([key,label,Icon]) => <button key={key} aria-pressed={mode === key} onClick={()=>switchMode(key)}>
          <Icon/>{label}
        </button>)}
      </div>
      <div className="atlas-actions">
        <button onClick={()=>create('node')}><Plus/>节点</button>
        <button onClick={()=>create('link')} className="primary"><Plus/>关系</button>
        <button title="导出当前筛选下的全部节点和关系 JSON" aria-label="导出图谱 JSON"
          disabled={!current.nodes.size} onClick={()=>downloadAtlas(serializeAtlas(current),'json')}><Download/></button>
      </div>
    </div>
    <div className="atlas-filter">
      <div className="atlas-search">
        <Search/>
        <input type="search" placeholder="查找节点" aria-label="查找节点" value={query}
          onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{
            if (!e.nativeEvent.isComposing && e.key === 'Enter' && matches[0]) locate(matches[0].id);
          }}/>
        {!!query.trim() && <section className="atlas-options">
          {matches.map(n => <button key={n.id} onClick={()=>locate(n.id)}>{n.name}<ChevronRight/></button>)}
          {!matches.length && <p>筛选范围内未找到该节点</p>}
        </section>}
      </div>
      <select value={scope === undefined ? 'all' : 'f'+scope} aria-label="筛选图谱专题"
        onChange={e=>{setFolder(e.target.value === 'all' ? undefined : e.target.value.slice(1));clear();setStep(null);setPlaying(false);setCluster('');}}>
        <option value="all">全部专题</option>
        {folders.map(f => <option key={f} value={'f'+f}>{f || '未分类'}</option>)}
      </select>
      <label className="atlas-check"><input type="checkbox" checked={explicit} onChange={e=>{setExplicit(e.target.checked);clear();}}/>隐藏推断和共现</label>
      <span className="atlas-metrics">{current.nodes.size} 个节点 · {current.edges.length} 条关系</span>
    </div>
    {mode === 'path' && <div className="atlas-path">
      <input aria-label="路径起点" placeholder="输入或选择起点" list="atlas-endpoints" value={from} onChange={e=>{setFrom(e.target.value);clear();}}/>
      <span>→</span>
      <input aria-label="路径终点" placeholder="输入或选择终点" list="atlas-endpoints" value={to} onChange={e=>{setTo(e.target.value);clear();}}/>
      <datalist id="atlas-endpoints">{leaders.slice(0,1000).map(n => <option key={n.id} value={n.name}/>)}</datalist>
      <label className="atlas-check"><input type="checkbox" checked={directed} onChange={e=>{setDirected(e.target.checked);clear();}}/>仅沿箭头</label>
      <button onClick={()=>{setFrom('');setTo('');clear();}}>重选</button>
    </div>}
    {mode === 'local' && anchor && <div className="atlas-path">
      <span>以「{anchor.name}」为中心</span>
      {[1,2,3].map(d => <button key={d} aria-pressed={depth === d} onClick={()=>{clear();setDepth(d);}}>{d} 层</button>)}
    </div>}
    {time && <div className="atlas-play">
      <select aria-label="时间轴类型" value={dated ? 'event' : 'collection'} onChange={e=>{
        setClock(e.target.value==='event' ? 'event' : 'collection');setStep(null);setPlaying(false);clear();
      }}>
        <option value="collection">入库顺序</option><option value="event" disabled={!years.length}>事件年代</option>
      </select>
      <button type="button" onClick={()=>{if (at >= total) setStep(1);setPlaying(!playing);}} disabled={total<2}
        aria-label={playing ? '暂停回放' : '开始回放'}>{playing ? <Pause/> : <Play/>}</button>
      <input aria-label="图谱回放" type="range" min={1} max={Math.max(1,total)} value={Math.max(1,at)}
        onChange={e=>{setStep(Number(e.target.value));setPlaying(false);}}/>
      <span>{dated ? '至 '+maxYear+' 年' : (at ? new Date(selectedDocs[at-1].createdAt).toLocaleDateString('zh-CN')+' · ' : '') + at+' / '+total}</span>
    </div>}
    <div className="atlas-grid">
      <div className={'atlas-stage'+(visible.nodes.size ? ' has-graph' : '')}>
        <AtlasCanvas visible={visible} mode={mode} seed={mode === 'local' ? anchor?.id ?? '' : ''}
          focus={focus} edgeId={edgeId} groups={groups} onNode={inspect} onEdge={selectEdge} clear={clear} center={center}/>
        {!visible.nodes.size && <div className="atlas-empty">
          <Waypoints/><p>{pathMessage || noData}</p>
          {!docs.length && <button className="primary" onClick={()=>create('node')}>新增节点</button>}
        </div>}
        {!!visible.nodes.size && <div className="atlas-legend">
          {cap ? <span>仅绘制 {visible.nodes.size} 个节点、{visible.edges.length} 条关系，可搜索全图</span>
            : <><span>标注</span><span>推断</span><span>同篇提及</span></>}
        </div>}
      </div>
      <aside className="atlas-sidebar" ref={sidebar}>
        {(edge || node) && <div className="atlas-side-head"><span>{edge ? '关系详情' : '节点详情'}</span>
          <button onClick={clear} aria-label="关闭详情"><X/></button></div>}
        {edge ? <>
          <div className="atlas-connection">
            <button onClick={()=>inspect(edge.from)}>{nodeName(edge.from)}</button>
            <span>{edge.co ? '↔' : '↓'} {edge.label}</span>
            <button onClick={()=>inspect(edge.to)}>{nodeName(edge.to)}</button>
          </div>
          {edge.co && <button className="atlas-text" onClick={()=>setEditor({kind:'link',from:nodeName(edge.from),to:nodeName(edge.to),folder:scope})}>
            <Plus/>补充具体关系</button>}
          <Evidence key={edge.id} edge={edge} work={work} edit={setEditor}/>
        </> : node ? <>
          <h3>{node.name}</h3>
          <p>{node.docs.length} 份资料 · 当前视图中有 {adjacent.length} 条关系</p>
          <div className="atlas-node-actions">
            <button className="primary" onClick={()=>inspect(node.id,true)}><Telescope/>拓展知识</button>
            <button onClick={()=>work.research(node.name)}><MessagesSquare/>深入研究</button>
            <button onClick={()=>switchMode('local')}><Focus/>设为中心</button>
            <button onClick={()=>work.track(node.name)}><Bell/>跟踪主题</button>
            <button onClick={()=>setEditor({kind:'rename',from:node.name})}><Pencil/>更名合并</button>
          </div>
          {adjacent.length > 0 && <h4>关联节点</h4>}
          {adjacent.slice(0,limit).map(e => <button key={e.id} className="atlas-item" onClick={()=>selectEdge(e.id)}>
            <span>{nodeName(neighbor(e,node.id))}</span><small>{e.co ? '↔' : e.from === node.id ? '→' : '←'} {e.label}</small>
          </button>)}
          <h4>关联资料</h4>
          {node.docs.slice(0,limit).map(doc=><button className="atlas-doc" key={doc.id} onClick={()=>work.open(doc.id)}>
            <FileText/>{doc.title}<ArrowUpRight/>
          </button>)}
          {(node.docs.length > limit || adjacent.length > limit) && <button className="atlas-text" onClick={()=>setLimit(limit+20)}>查看更多</button>}
        </> : <>
          <h3>{names[mode]}</h3>
          {mode === 'path' ? <>
            <p>{path ? '最短路径经过 '+path.edges.length+' 条关系。' : '选择起点和终点，可点击画布中的节点。'}连通路径仅表示关联。</p>
            {path?.ids.map((id,i) => <div key={id}>
              <button className="atlas-item" onClick={()=>inspect(id)}><span>{nodeName(id)}</span><ChevronRight/></button>
              {path.edges[i] && <button className="atlas-text" onClick={()=>selectEdge(path.edges[i].id)}>
                {path.edges[i].co ? '↕' : path.edges[i].from === id ? '↓' : '↑'} {path.edges[i].label}
                {path.edges[i].inferred && '（推断）'}
              </button>}
            </div>)}
          </> : mode === 'cluster' ? <>
            <p>按连接密度聚成 {groups.length} 个社群，以关联最强的节点命名。选择一个社群可单独查看。</p>
            <button className="atlas-item" aria-pressed={!activeGroup} onClick={()=>setCluster('')}>全部社群</button>
            {groups.slice(0,limit).map((members,i) => <button className="atlas-item" key={members[0].id} aria-pressed={members === activeGroup}
              onClick={()=>setCluster(members === activeGroup ? '' : members[0].id)}>
              <i style={{background:palette[i%palette.length]}}/><span>{members[0].name}</span><small>{members.length} 个节点</small>
            </button>)}
            {groups.length > limit && <button className="atlas-text" onClick={()=>setLimit(limit+20)}>更多社群</button>}
          </> : <>
            {time && <p>{dated ? '按关系中的年份累积回放，仅展示有年份的关系。' : '按资料的入库先后展示现有内容。'}</p>}
            {causal && <p>按关系描述中的因果或影响词筛选。请点击连线核对原文，推断需进一步验证。</p>}
            {!time && !causal && <p>单击连线查看依据，双击节点拓展知识。拖动节点调整布局，滚轮或双指缩放。</p>}
            {mode === 'all' && !!suggestions.length && <>
              <h4>可能是同一实体</h4>
              {suggestions.slice(0,3).map(([a,b])=><button className="atlas-item" key={a.id}
                onClick={()=>setEditor({kind:'rename',from:a.name,to:b.name})}><span>{a.name} · {b.name}</span><ChevronRight/></button>)}
            </>}
            {!!current.nodes.size && <>
              <h4>{mode === 'local' ? '附近节点' : '主要节点'}</h4>
              {[...current.nodes.values()].sort(rank).slice(0,limit).map(n=><button className="atlas-item" key={n.id} onClick={()=>locate(n.id)}>
                <CircleDot style={{color:palette[(zones.get(n.id) ?? 0)%palette.length]}}/><span>{n.name}</span><small>{n.docs.length} 份资料</small>
              </button>)}
              {current.nodes.size > limit && <button className="atlas-text" onClick={()=>setLimit(limit+20)}>更多节点</button>}
            </>}
          </>}
        </>}
      </aside>
    </div>
    {editor && <AtlasEditor key={editor.kind} work={work} graph={global} action={editor} close={()=>setEditor(null)} saved={onSaved} replace={setEditor}/>}
  </div>;
}
