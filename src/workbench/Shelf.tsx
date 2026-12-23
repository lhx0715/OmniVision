import { useMemo, useState } from 'react'
import { Clock3, Layers3, Plus, Folder, Pin, Search, Upload, Network, Star, Sparkles, ArrowLeft, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { WorkProps } from './types'
import { needsReview } from './digest'
import { kit } from './kit'
import { collect, db, edit } from './db'

import { kinds, subject, prettyDate } from './capture'
const pageSize=20
export function Starter({notify,atlas}: Pick<WorkProps,'atlas'|'notify'>) {
  const [busy,setBusy]=useState(false)
  async function start() {
    setBusy(true)
    try {
      let count=0
      await db.transaction('rw',db.docs,async()=>{
        for(const draft of kit) if ((await collect(draft)).inserted) count++
      })
      notify('已添加 '+count+' 份示例资料，可在知识库中删除')
      atlas('苹果')
    } catch {notify('未能添加示例，请检查浏览器存储权限。')}
    finally{setBusy(false)}
  }
  return <button className="os-btn" disabled={busy} onClick={start}><Network/>{busy?'正在生成…':'载入 5 份示例并查看图谱'}</button>
}

export function Shelf({work,create}:{work:WorkProps;create:()=>void}) {
  const {docs,open,notify,atlas,research}=work
  const [q,search]=useState('')
  const [kind,filter]=useState('')
  const [review,setReview]=useState(false)
  const [starred,star]=useState(false)
  const [folder,pick]=useState<string|null>(null)
  const [page,show]=useState(0)
  const [selected,select]=useState<string[]>([])
  const [dest,move]=useState('')
  const counts=useMemo(()=>{
    const names=new Map<string,number>()
    for(const d of docs)names.set(d.folder,(names.get(d.folder)??0)+1)
    return [...names].sort(([a],[b])=>a.localeCompare(b,'zh-CN'))
  },[docs])
  const stale=useMemo(()=>new Set(docs.filter(d=>needsReview(d)).map(d=>d.id)),[docs])
  const query=q.trim().toLowerCase()
  const results=useMemo(()=> docs.filter(d=>(folder===null||d.folder===folder)&&(!starred||d.pinned)&&(!review||stale.has(d.id))&&(!kind || d.kind===kind)
    && (!query || [d.title,d.folder,d.summary,...d.entities,...d.tags,...d.relations.map(r=>[r.from,r.relation,r.to].join(' ')),d.text].some(t=>t.toLowerCase().includes(query))))
    .sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.updatedAt-a.updatedAt), [docs,folder,starred,kind,query,stale,review])
  const current=Math.min(page,Math.max(Math.ceil(results.length/pageSize)-1,0))
  const slice=results.slice(current*pageSize,(current+1)*pageSize)
  function reset() {pick(null);star(false);setReview(false);filter('');search('');show(0)}
  async function batch(action:'move'|'delete'){
    if(action==='delete'&&!window.confirm('确定从本机删除所选的 '+selected.length+' 份资料和依赖这些资料的关系？'))return
    try{
      if(action==='move')await work.bulkEdit(selected.map(id=>({id,changes:{folder:dest.trim()}})))
      else await db.docs.bulkDelete(selected)
      notify(action==='move'?'已移动资料':'已删除所选资料'); select([]); reset()
    } catch { notify('操作失败，请检查存储空间。') }
  }
  if(!docs.length)return <>
    <section className="os-welcome">
      <div><span className="os-overline">PERSONAL LIBRARY</span>
      <h2>从第一份资料开始</h2>
      <p>写下想法、导入文件，或在全景检索中收藏报告。<br/>同一主题下的资料可以互相连接，形成你的知识图谱。</p>
      <div className="os-actions"><Link className="os-btn solid" to="/studio/import"><Upload/>导入资料</Link>
        <button className="os-btn" onClick={create}><Plus/>新建笔记</button></div></div>
      <img alt="" src="/globe.svg"/>
    </section>
    <section className="os-sample"><div><div className="os-overline">示例专题</div>
      <h3>苹果产品史 · 从 iPod 到 iPhone</h3>
      <p>阅读 5 份历史摘记，沿着发布时间和产品关系查看原始来源。</p></div>
      <Starter atlas={atlas} notify={notify}/></section>
  </>
  return <div className="os-shelf">
    <aside className="os-folders">
      <button aria-pressed={!starred&&!review&&folder===null} onClick={reset}><Layers3/>全部资料<b>{docs.length}</b></button>
      <button aria-pressed={starred} onClick={()=>{reset();star(true)}}><Star/>已置顶<b>{docs.filter(d=>d.pinned).length}</b></button>
      {(review||stale.size>0)&&<button aria-pressed={review} onClick={()=>{reset();setReview(true)}}><Clock3/>待复核<b>{stale.size}</b></button>}
      <h3>专题</h3>
      {counts.map(([f,n])=><button key={f} aria-pressed={folder===f} onClick={()=>{reset();pick(f)}}><Folder/><span>{f||'未分类'}</span><b>{n}</b></button>)}
    </aside>
    <div className="min-w-0">
      <div className="os-actions">
        <label className="os-search"><Search size={17}/><input type="search" placeholder="搜索标题、正文、实体或标签" value={q} onChange={e=>{search(e.target.value);show(0)}}/></label>
        <select aria-label="资料类型" className="os-field" value={kind} onChange={e=>{filter(e.target.value);show(0)}}>
          <option value="">所有类型</option>{Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select>
        <button className="os-btn solid" onClick={create}><Plus/>新建笔记</button>
      </div>
      <div className="os-actions my-4 text-xs text-slate-400">
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!slice.length&&slice.every(d=>selected.includes(d.id))}
          onChange={e=>select(e.target.checked?[...new Set([...selected,...slice.map(d=>d.id)])]:selected.filter(id=>!slice.some(d=>d.id===id)))}/>本页全选</label>
        <span>共 {results.length} 份</span>
        {!!selected.length && <>
          <span>已选 {selected.length} 份</span>
          <input className="os-field" maxLength={100} list="os-folders" placeholder="专题名，留空移至未分类" value={dest} onChange={e=>move(e.target.value)}/>
          <button className="os-btn" onClick={()=>batch('move')}>移动</button>
          <button className="os-btn danger" onClick={()=>batch('delete')}>删除所选</button>
          <button onClick={()=>select([])}>取消选择</button>
        </>}
      </div>
      {slice.map(d=><div className="os-row" key={d.id}>
        <input type="checkbox" checked={selected.includes(d.id)} aria-label={'选择 '+d.title} onChange={e=>select(e.target.checked?[...selected,d.id]:selected.filter(id=>id!==d.id))}/>
        <button className="os-preview" onClick={()=>open(d.id)}>
          <span className="os-mini"><strong>{kinds[d.kind]}</strong>{d.folder||'未分类'} · <time className="whitespace-nowrap"><span className="sm:hidden">{new Date(d.updatedAt).toLocaleDateString('zh-CN',{month:'short',day:'numeric'})}</span><span className="hidden sm:inline">{prettyDate(d.updatedAt)}</span></time> {d.sources.length>0&&<span className="hidden sm:inline"> · {d.sources.length} 个来源</span>}</span>
          <h3>{d.title}</h3><p>{d.summary || d.text.slice(0,180)}</p>
          {!!d.tags.length&&<div className="os-tags">{d.tags.slice(0,6).map(t=><span key={t}># {t}</span>)}</div>}
        </button>
        <div className="os-rowtools">
          <button title={d.pinned?'取消置顶':'置顶'} aria-pressed={d.pinned} onClick={()=>edit(d.id,{pinned:!d.pinned}).catch(()=>notify('置顶失败'))}><Pin size={16}/></button>
          <button title="在图谱中定位" onClick={()=>atlas(subject(d))}><Network size={16}/></button>
          <button title="以此为起点研究" onClick={()=>research(subject(d))}><Sparkles size={16}/></button>
        </div>
      </div>)}
      {!results.length&&<p className="os-hint">未找到匹配的资料。<button onClick={reset}>清除筛选</button></p>}
      {results.length>pageSize&&<div className="os-actions mt-4">
        <button className="os-btn" disabled={!current} onClick={()=>show(current-1)}><ArrowLeft/>上一页</button>
        {current+1} / {Math.ceil(results.length/pageSize)}
        <button className="os-btn" disabled={(current+1)*pageSize>=results.length} onClick={()=>show(current+1)}>下一页<ArrowRight/></button>
      </div>}
    </div>
  </div>
}
