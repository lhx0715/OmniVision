import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { ExpStep, ExpNode, ExpEdge } from '@/store/explore'
import { Modal } from './Reader'
import { stepDraft } from './capture'
import { collect } from './db'
import type { Draft } from './types'
import './workspace.css'

function Review({draft}:{draft:Draft}){
  const [folder,setFolder]=useState(draft.folder)
  const [summary,setSummary]=useState(draft.summary)
  const [rows,setRows]=useState(()=>draft.relations.map(r=>({...r,keep:true})))
  const [saved,setSaved]=useState<Awaited<ReturnType<typeof collect>>>()
  const [error,warn]=useState('')
  const [busy,setBusy]=useState(false)
  async function save(){
    setBusy(true)
    warn('')
    try{
      const relations=rows.filter(row=>row.keep).map(row=>({
        from:row.from,to:row.to,relation:row.relation.trim(),evidence:draft.summary || draft.title,inferred:true,
      }))
      const text=[draft.title,summary,...relations.map(r=>[r.from,r.relation,r.to].join(' → '))].filter(Boolean).join('\n\n')
      // Keep successive selections independent. Exact copies are deduplicated by body.
      setSaved(await collect({...draft,folder,summary,relations,text}))
    }catch(e){warn(e instanceof Error?e.message:'保存失败，请重试。')}
    finally{setBusy(false)}
  }
  if(saved)return <div role="status" className="os-actions">
    {saved.inserted?'已保存选中的内容':'这份资料已在本机'}
    <Link className="os-btn solid" to={'/studio?doc='+encodeURIComponent(saved.doc.id)}>查看资料</Link>
    <Link className="os-btn" to="/studio/atlas" state={{topic:saved.doc.entities[0]}}>查看图谱</Link>
  </div>
  return <form className="os-form" onSubmit={e=>{e.preventDefault();void save()}}>
    <label>专题<input className="os-field" value={folder} maxLength={100} onChange={e=>setFolder(e.target.value)}/></label>
    <label>摘要<textarea className="os-field" rows={4} maxLength={5000} value={summary} onChange={e=>setSummary(e.target.value)}/></label>
    {draft.sources.length>0&&<div className="os-detail"><h3>本步参考来源</h3>
      {draft.sources.map((s,i)=><a href={s.url} target="_blank" rel="noreferrer" key={i}>{s.title} ↗</a>)}</div>}
    {rows.length>0&&<>
      <p>勾选需要加入图谱的关系，可修改关系名称。探索推断会标为待核实。</p>
      {rows.map((row,i)=><div className="os-actions" key={i}>
        <input type="checkbox" checked={row.keep} aria-label={'保留 '+row.from+' 到 '+row.to}
          onChange={e=>setRows(rows.map((r,k)=>i===k?{...r,keep:e.target.checked}:r))}/>
        {row.from} → <input required disabled={!row.keep} className="os-field flex-1 basis-24" aria-label={'关系 '+(i+1)}
          maxLength={100} value={row.relation} onChange={e=>setRows(rows.map((r,k)=>i===k?{...r,relation:e.target.value}:r))}/> → {row.to}
      </div>)}
    </>}
    <button disabled={busy} className="os-btn solid">保存本步与 {rows.filter(r=>r.keep).length} 条关系</button>
    {error&&<p role="alert" className="os-warning">{error}</p>}
  </form>
}

export default function Transfer({steps,nodes,edges,close}:{steps:ExpStep[];nodes:ExpNode[];edges:ExpEdge[];close:()=>void}){
  const [id,choose]=useState(steps.at(-1)?.id)
  const step=steps.find(s=>s.id===id)
  return <div className="os" style={{display:'contents'}}>
    <Modal title="转入本机知识库" close={close}>
      <p className="os-hint">仅复制选中的探索步骤。内容保存在当前浏览器，退出账户后依然可见。</p>
      <select className="os-field w-full mb-4" aria-label="选择探索步骤" value={id} onChange={e=>choose(e.target.value)}>
        {steps.map(s=><option key={s.id} value={s.id}>第 {s.stepIndex} 步 · {s.question}</option>)}
      </select>
      {step&&<Review key={step.id} draft={stepDraft(step,nodes,edges)}/>}
    </Modal>
  </div>
}
