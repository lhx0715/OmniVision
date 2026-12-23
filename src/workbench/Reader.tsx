import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Bell, CheckCheck, Download, Edit3, Network, Plus, Sparkles, Trash2, X } from 'lucide-react'
import type { Doc, WorkProps } from './types'
import { needsReview } from './digest'
import { collect, download, markReviewed } from './db'
import { neighbors, subject, prettyDate, kinds } from './capture'
import { analyze, draftTitle, termsFromInput } from './ingestText'

export function Modal({children,close,title}:{children:ReactNode;close:()=>void;title:string}) {
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current;el.showModal();return()=>el.close()},[])
  return <dialog className="os-modal" ref={ref} aria-label={title}
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>
    <div><header><strong>{title}</strong><button aria-label="关闭窗口" onClick={close}><X size={19}/></button></header>
      <div className="os-modal-body">{children}</div>
    </div>
  </dialog>
}

export default function Reader({work,doc,close}:{work:WorkProps;doc?:Doc;close:()=>void}) {
  const [editing,start]=useState(!doc)
  const [saving,lock]=useState(false)
  const [error,fail]=useState('')
  const [title,name]=useState(doc?.title ?? '')
  const [text,write]=useState(doc?.text ?? '')
  const [summary,describe]=useState(doc?.summary ?? '')
  const [folder,pick]=useState(doc?.folder ?? '')
  const [tags,tag]=useState(doc?.tags.join('，') ?? '')
  const [entities,addEntities]=useState(doc?.entities.join('，') ?? '')
  const [relations,link]=useState(doc?.relations ?? [])
  const [sources,cite]=useState(doc?.sources ?? [])
  const dirty=useRef(false)
  const done=()=>{if(!dirty.current || confirm('放弃尚未保存的更改？')) close()}
  function organize(){
    const info=analyze(title,text,work.docs)
    if(!title.trim())name(draftTitle('',text))
    describe(info.summary);pick(folder||info.folder);tag([...new Set([...termsFromInput(tags),...info.tags])].join('，'))
    addEntities([...new Set([...termsFromInput(entities),...info.entities])].join('，'))
    link([...relations,...info.relations.filter(r=>!relations.some(old=>r.from===old.from&&r.to===old.to&&r.relation===old.relation))])
    dirty.current=true
  }
  async function save(){
    if(!text.trim())return fail('请先填写正文。')
    lock(true);fail('')
    const data={title:draftTitle(title,text),text,summary,folder,tags:termsFromInput(tags),entities:termsFromInput(entities),
      sources:sources.filter(s=>s.url.trim()).map(s=>({...s,url:s.url.trim(),title:s.title.trim()||s.url.trim().slice(0,500)})),relations}
    try{
      if(doc) {
        await work.edit(doc.id,data)
        work.notify('已更新资料和图谱')
      } else {
        const {inserted}=await collect({...data,kind:'note'})
        if(!inserted){fail('正文与已有资料相同。请补充内容或编辑原资料。');return}
        work.notify('笔记已存入本机')
      }
      close()
    } catch(e){fail(e instanceof Error?e.message:'保存失败，请重试。')}
    finally{lock(false)}
  }
  async function remove(){
    if (!confirm('确认从本机删除「'+doc.title+'」？仅由它支持的图谱关系也会移除。'))return
    try{await work.remove(doc.id);close();work.notify('已删除资料')}catch{fail('删除失败，请重试。')}
  }
  return <Modal close={done} title={editing?(doc?'编辑资料':'新建笔记'):kinds[doc.kind]+' · '+(doc.folder||'未分类')}>
    {editing?<form className="os-form" onChange={()=>{dirty.current=true}} onSubmit={e=>{e.preventDefault();void save()}}>
      <label>标题<input className="os-field" maxLength={500} autoFocus value={title} onChange={e=>name(e.target.value)} placeholder="留空使用正文第一行"/></label>
      <label>正文<textarea rows={8} maxLength={2000000} className="os-field" value={text} required onChange={e=>write(e.target.value)} placeholder="记录观点、摘抄或研究问题…"/></label>
      <div className="os-actions"><button type="button" className="os-btn" onClick={organize} disabled={!text.trim()}><Sparkles/>本地整理</button>
        <span className="os-mini">生成摘要，建议专题、标签和关联</span></div>
      <label>摘要<textarea className="os-field" rows={2} value={summary} maxLength={5000} onChange={e=>describe(e.target.value)}/></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>专题<input className="os-field" maxLength={100} list="os-folders" value={folder} onChange={e=>pick(e.target.value)} placeholder="新建或选择专题"/></label>
        <label>标签<input className="os-field" value={tags} onChange={e=>tag(e.target.value)} placeholder="用逗号分隔"/></label>
      </div>
      <label>图谱实体<input className="os-field" value={entities} onChange={e=>addEntities(e.target.value)} placeholder="如 乔布斯，苹果，iPhone"/></label>
      {relations.map((r,i)=><div key={i} className="os-actions">{r.from} → {r.relation} → {r.to} {r.inferred?'· 待核实':''}
        <button type="button" onClick={()=>{link(relations.filter((_,k)=>k!==i));dirty.current=true}} aria-label="移除关系"><X size={15}/></button></div>)}
      {sources.map((s,i)=><div key={i} className="flex gap-2 items-center">
        <input className="os-field flex-1" aria-label="来源标题" maxLength={500} value={s.title} placeholder="来源标题" onChange={e=>cite(sources.map((v,j)=>i===j?{...v,title:e.target.value}:v))}/>
        <input className="os-field flex-[2]" aria-label="来源网址" type="url" maxLength={4096} value={s.url} placeholder="https://" onChange={e=>cite(sources.map((v,j)=>i===j?{...v,url:e.target.value}:v))}/>
        <button type="button" aria-label="移除来源" onClick={()=>{cite(sources.filter((_,j)=>i!==j));dirty.current=true}}><X size={15}/></button>
      </div>)}
      <div className="os-actions">
        <button className="os-btn" type="button" onClick={()=>cite([...sources,{title:'',url:''}])}><Plus/>添加来源</button>
        <button className="os-btn solid ml-auto" disabled={saving}>{doc?'保存修改':'保存笔记'}</button>
      </div>
    </form>:<>
      <h2>{doc.title}</h2>
      <p className="os-mini mt-2">收藏于 {prettyDate(doc.createdAt)} · {doc.text.length.toLocaleString()} 字</p>
      <div className="os-actions my-5">
        <button className="os-btn solid" onClick={()=>{close();work.research(subject(doc))}}><Sparkles/>继续研究</button>
        <button className="os-btn" onClick={()=>{close();work.atlas(subject(doc))}}><Network/>图谱定位</button>
        <button className="os-btn" onClick={()=>{close();work.track(subject(doc))}}><Bell/>跟踪主题</button>
        <button className="os-btn" onClick={()=>start(true)}><Edit3/>编辑</button>
        <button className="os-btn" onClick={()=>download(doc.title.slice(0,70)+'.txt', [doc.title,doc.text,...doc.relations.map(r=>r.from+' → '+r.relation+' → '+r.to+(r.inferred?'（待核实）':'')),...doc.sources.map(s=>s.title+' '+s.url)].join('\n\n'),'text/plain')}><Download/>导出</button>
        <button className="os-btn danger" aria-label="删除资料" onClick={remove}><Trash2/></button>
      </div>
      {doc.summary && doc.summary!==doc.text&&<p className="os-abstract">{doc.summary}</p>}
      <div className="os-body">{doc.text}</div>
      {!!doc.sources.length&&<section className="os-detail"><h3>参考来源</h3>{doc.sources.map((s,i)=>
        <a key={i} href={s.url} target="_blank" rel="noreferrer">{s.title} <ArrowUpRight size={14}/></a>)}</section>}
      {(doc.sources.length>0||doc.kind==='report'||doc.kind==='card')&&!doc.tags.includes('周报')&&<div className="os-actions mt-4">
        {needsReview(doc)&&<span className="text-amber-200 text-sm">超过 90 天未复核</span>}
        {doc.reviewedAt&&<span className="os-mini">上次复核于 {prettyDate(doc.reviewedAt)}</span>}
        <button className="os-btn" onClick={async()=>{
          try{await markReviewed(doc.id);work.notify('已记录复核时间')}catch{fail('无法记录复核时间，请重试。')}
        }}><CheckCheck/>我已核对原文</button>
      </div>}
      {!!doc.relations.length&&<details className="os-detail"><summary>图谱关系 · {doc.relations.length}</summary>
        {doc.relations.map((r,i)=><div key={i}>
          <button className="os-related" onClick={()=>{close();work.atlas(r.from)}}>
            {r.from} → {r.relation} → {r.to}{r.inferred?' · 待核实':''}
            {(r.date||r.evidence)&&<span>{r.date} {r.evidence?.slice(0,250)}</span>}
          </button>
          {r.url&&<a href={r.url} target="_blank" rel="noreferrer">关系来源 <ArrowUpRight size={14}/></a>}
        </div>)}
      </details>}
      {!!doc.entities.length&&<section className="os-detail"><h3>关联实体</h3><div className="os-actions">{doc.entities.map(t=><button className="os-btn" key={t} onClick={()=>{close();work.atlas(t)}}>{t}</button>)}</div></section>}
      {neighbors(doc,work.docs).slice(0,5).map(({doc:other,common})=><button className="os-related" key={other.id} onClick={()=>work.open(other.id)}>
        {other.title}<span>共同提及 {common.slice(0,3).join('、')}</span></button>)}
    </>}
    {error&&<p className="os-warning mt-3" role="alert">{error}</p>}
  </Modal>
}
