import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, ChevronRight, ChevronLeft, NotebookPen, ArrowUpRight, CheckCheck, Pause, Play, Plus, RefreshCw, Trash2, Radio, Library, Unlink, Rss } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { accountJson } from '@/lib/accountApi'
import { useAuthStore } from '@/store/auth'
import type { WorkProps } from './types'
import { db, download, collect, uid } from './db'
import { digest } from './digest'
import { prettyDate } from './capture'
import { newWatch, watchSchema, type Watch } from '@shared/watch'
import { refreshWatch } from './watchLocal'
import './pulse.css'

const hoursLabel={6:'每 6 小时',24:'每天',168:'每周'}
type Command='pause'|'resume'|'read'|'delete'|'refresh'
const unread=(w:Watch)=>w.entries.filter(e=>e.foundAt>w.lastRead).length
const date=(ms:number)=>new Date(ms).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})

export default function Pulse(work:WorkProps){
  const [week,setWeek]=useState(0)
  const [view,show]=useState<'feed'|'week'>('feed')
  const [query,search]=useState(work.topic.slice(0,160))
  const [hours,cadence]=useState<Watch['hours']>(24)
  const [target,setTarget]=useState('')
  const [mode,setMode]=useState(false)
  const [cloud,setCloud]=useState<{user:string;items:Watch[]}>()
  const [warnings,warn]=useState('')
  const [busy,run]=useState(false)
  const [limit,more]=useState(15)
  const [onlyNew,only]=useState(false)
  const user=useAuthStore(s=>s.user?.id)
  const local=useLiveQuery(()=>db.watches.toArray(),[],[])
  const load=useCallback(async(catchUp=false)=>{
    if(!user)return
    const fetchItems=async()=>{
      const data=await accountJson<{watches:unknown[]}>('/api/watch')
      return watchSchema.array().parse(data.watches) as Watch[]
    }
    const items=await fetchItems()
    setCloud({user,items})
    if(catchUp&&items.some(w=>!w.paused&&w.nextCheck<=Date.now())&&useAuthStore.getState().user?.id===user){
      await accountJson('/api/watch/due',{method:'POST'})
      if(useAuthStore.getState().user?.id===user)setCloud({user,items:await fetchItems()})
    }
  },[user])
  useEffect(()=>{
    if(!user)return
    const sync=()=>void load(true).catch(()=>warn('云端订阅暂不可用。本机订阅仍可使用。'))
    sync()
    const timer=setInterval(sync,60000)
    return ()=>clearInterval(timer)
  },[user,load])
  const watches=useMemo(()=>[...local,...(user&&cloud?.user===user?cloud.items:[])].sort((a,b)=>b.createdAt-a.createdAt),[local,cloud,user])
  const current=watches.find(w=>w.id===target)
  const report=useMemo(()=>digest(work.docs,watches,week),[work.docs,watches,week])
  const entries=(current?[current]:watches).flatMap(w=>w.entries.filter(e=>!onlyNew||e.foundAt>w.lastRead).map(e=>({w,e}))).sort((a,b)=>b.e.foundAt-a.e.foundAt)
  const count=watches.reduce((sum,w)=>sum+unread(w),0)
  const isCloud=(w:Watch)=>!!user&&cloud?.user===user&&cloud.items.some(c=>c.id===w.id)
  useEffect(()=>{
    if(!local.some(w=>!w.paused))return
    try {
      if(!localStorage.getItem('ov:watch')){
        localStorage.setItem('ov:watch','1');window.dispatchEvent(new Event('ov:watch'))
      }
    } catch {warn('浏览器禁用了本地存储，请手动更新订阅。')}
  },[local])
  async function perform(task:()=>Promise<void>){
    run(true);warn('')
    try{await task()}catch(e){warn(e instanceof Error?e.message:'操作失败，请重试。')}
    finally{run(false)}
  }
  async function subscribe(){
    const topic=query.trim()
    if(!topic)return
    const existing=watches.find(w=>w.topic.toLowerCase()===topic.toLowerCase())
    if(existing){setTarget(existing.id);warn('已有相同订阅，已为你打开。');return}
    only(false);more(15)
    if(user&&mode){
      await accountJson('/api/watch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topic,hours})})
      await load();setTarget('')
    } else {
      const watch=newWatch(uid(),topic,hours)
      await db.watches.add({...watch,nextCheck:Date.now()+60000})
      setTarget(watch.id)
      await refreshWatch(watch.id,true)
    }
    search('')
  }
  async function act(w:Watch,action:Command){
    if(action==='delete'&&!confirm('取消「'+w.topic+'」订阅并清除它的更新记录？已收藏的资料会保留。'))return
    if(isCloud(w)){
      await accountJson('/api/watch/'+w.id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})})
      await load()
    } else if(action==='read')await db.watches.update(w.id,{lastRead:Date.now()})
    else if(action==='delete')await db.watches.delete(w.id)
    else if(action==='refresh')await refreshWatch(w.id,true)
    else{
      const paused=action==='pause'
      await db.watches.update(w.id,{paused,nextCheck:paused?0:Date.now()+60000})
      if(!paused)await refreshWatch(w.id,true)
    }
    if(action==='delete') setTarget('')
  }
  function select(id:string){setTarget(id);more(15);only(false)}
  async function save(){
    const result=await collect({title:report.title,kind:'report',text:report.text,folder:'知识周报',tags:['周报'],sources:report.sources})
    work.open(result.doc.id)
  }
  return <div className="pulse-page">
    <div className="os-actions mb-5">
      <button className={'os-btn '+(view==='feed'?'solid':'')} onClick={()=>show('feed')}><Radio/>主题动态 {count||''}</button>
      <button className={'os-btn '+(view==='week'?'solid':'')} onClick={()=>show('week')}><NotebookPen/>知识周报</button>
      {busy&&<span role="status" className="os-mini">正在更新…</span>}
    </div>
    {warnings&&<p className="os-warning mb-4" role="alert">{warnings}</p>}
    {view==='feed'?<>
      <section className="os-tile pulse-sub">
        <form className="os-actions" onSubmit={e=>{e.preventDefault();void perform(subscribe)}}>
          <input className="os-field" value={query} maxLength={160} onChange={e=>search(e.target.value)} placeholder="想持续了解什么？如人形机器人" aria-label="订阅主题" required/>
          <select className="os-field" aria-label="更新周期" value={hours} onChange={e=>cadence(Number(e.target.value) as Watch['hours'])}>
            {Object.entries(hoursLabel).map(([val,label])=><option key={val} value={val}>{label}</option>)}
          </select>
          {user&&<select className="os-field" aria-label="订阅位置" value={mode?'cloud':'local'} onChange={e=>setMode(e.target.value==='cloud')}>
            <option value="local">本机订阅</option><option value="cloud">云端订阅</option>
          </select>}
          <button className="os-btn solid" disabled={!query.trim()||busy}><Plus/>订阅并查询</button>
        </form>
        <p className="os-mini mt-3">订阅会定期把主题发给公开资料源。{user&&mode?'由服务器按调度检查，打开本页时会补查到期主题。':'本机订阅在本站打开时更新，离线期间的检查会在重开后补做。'}记录首次发现或摘要变化时间。</p>
      </section>
      <section className="pulse-layout">
        <div className="os-folders">
          <button aria-pressed={!current} onClick={()=>select('')}><Rss/>全部主题 <b>{watches.length}</b></button>
          {watches.map(w=><button key={w.id} aria-pressed={target===w.id} onClick={()=>select(w.id)}>
            {w.paused?<Pause/>:<Radio/>}<span>{w.topic}</span><b>{w.error?'!':unread(w)||''}</b>
          </button>)}
        </div>
        <div className="min-w-0">
          {current&&<div className="os-tile pulse-sub mb-4">
            <h3>{current.topic}</h3>
            <p className="os-mini my-3">{isCloud(current)?'云端':'本机'} · {hoursLabel[current.hours]} · {current.paused?'已暂停':current.lastChecked?'上次成功 '+date(current.lastChecked):'等待更新'}
            {!current.paused&&current.nextCheck>0&&' · 下次检查 '+date(current.nextCheck)}</p>
            <div className="os-actions">
              <button className="os-btn" disabled={busy} onClick={()=>perform(()=>act(current,'refresh'))}><RefreshCw/>立即更新</button>
              <button className="os-btn" disabled={busy} onClick={()=>perform(()=>act(current,current.paused?'resume':'pause'))}>{current.paused?<><Play/>恢复</>:<><Pause/>暂停</>}</button>
              <button className="os-btn" disabled={busy||!unread(current)} onClick={()=>perform(()=>act(current,'read'))}><CheckCheck/>全部已读</button>
              <button className="os-btn danger" disabled={busy} onClick={()=>perform(()=>act(current,'delete'))}><Trash2/>取消订阅</button>
            </div>
            {current.error&&<p className="os-warning mt-3" role="alert">{current.error}</p>}
          </div>}
          {!!watches.length&&<label className="os-mini mb-3"><input type="checkbox" checked={onlyNew} onChange={e=>only(e.target.checked)}/>只看未读</label>}
          {!entries.length&&!busy&&<div className="os-tile pulse-sub"><h3>{watches.length?'暂无匹配的公开资料':'为你的研究设置一个长期主题'}</h3>
            <p className="os-hint">发现新链接或摘要更新时，资料会出现在这里。选择有用的内容存入知识库，再展开研究。</p>
            {!watches.length&&<div className="os-actions">{[...new Set([...work.docs.flatMap(d=>d.entities).slice(0,3),'人工智能','商业航天','可再生能源'])].map(t=><button key={t} className="os-btn" onClick={()=>search(t.slice(0,160))}>{t}</button>)}</div>}
          </div>}
          {entries.slice(0,limit).map(({w,e})=><article key={w.id+e.url} className="os-tile pulse-sub mb-3">
            <span className="os-mini"><strong>{w.topic}</strong>{e.foundAt>w.lastRead?'未读 · ':''}{e.changed?'摘要更新':'发现资料'} · {date(e.foundAt)}</span>
            <a className="pulse-link" href={e.url} target="_blank" rel="noreferrer">{e.title} <ArrowUpRight size={15}/></a>
            <p>{e.snippet}</p>
            {e.previous&&<details className="os-hint"><summary>查看上一次内容 · {date(e.previous.foundAt)}</summary>
              <p className="os-abstract mt-2">{e.previous.title}<br/>{e.previous.snippet}</p></details>}
            <div className="os-actions mt-3">
              <button className="os-btn" onClick={()=>perform(async()=>{
                const doc=await work.add({kind:'web',title:e.title,text:e.title+'\n'+(e.snippet||e.url),sources:[e],
                  folder:'订阅摘录',entities:[w.topic,e.title.slice(0,255)],tags:['订阅']})
                work.open(doc.id)
              })}><Library/>收藏摘要</button>
              <Link className="os-btn" to="/studio/import" state={{topic:e.url}}>导入全文</Link>
              <button className="os-btn" onClick={()=>work.research(w.topic)}>继续研究</button>
            </div>
          </article>)}
          {entries.length>limit&&<button className="os-btn" onClick={()=>more(limit+15)}>更多动态</button>}
        </div>
      </section>
    </>:<section className="os-tile pulse-sub">
      <div className="os-actions">
        <button className="os-btn" aria-label="上周" onClick={()=>setWeek(week+1)}><ChevronLeft/></button>
        <h2>{report.title}</h2>
        <button className="os-btn" disabled={!week} aria-label="下一周" onClick={()=>setWeek(week-1)}><ChevronRight/></button>
        <button className="os-btn ml-auto" onClick={()=>perform(save)}><NotebookPen/>保存周报</button>
        <button className="os-btn" onClick={()=>download(report.title+'.md',report.text)}><Download/>导出周报</button>
      </div>
      <p className="os-hint">{prettyDate(report.from)} 至 {prettyDate(report.to-1)} · 基于当前保留的资料与订阅动态</p>
      <div className="pulse-stats">{[['新增资料',report.added.length],['订阅变化',report.sources.length],['跨资料关联',report.bridges.length],['待复核',report.stale.length]].map(([s,n])=><div key={s}>{s}<b>{n}</b></div>)}</div>
      <h3>本周收藏</h3>
      {!report.added.length&&<p className="os-hint">本周还没有新资料。<Link to="/studio/import">导入资料</Link></p>}
      {report.added.map(doc=><button key={doc.id} className="os-related" onClick={()=>work.open(doc.id)}>{doc.title}<span>{(doc.summary||doc.text).slice(0,160)}</span></button>)}
      {!!report.sources.length&&<h3>订阅变化</h3>}
      {report.sources.map((s,i)=><a className="os-related" key={i} href={s.url} target="_blank" rel="noreferrer">{s.title}<span>{s.topic} · {s.changed?'摘要更新':'新资料'} · {s.snippet}</span></a>)}
      {!!report.bridges.length&&<h3>跨资料关联</h3>}
      {report.bridges.map(([name,ds])=><button className="os-related" key={name} onClick={()=>work.atlas(name)}>{name} · {ds.length} 份资料 <ChevronRight size={14}/><span>{ds.slice(0,3).map(d=>d.title).join(' / ')}</span></button>)}
      {!!report.gaps.length&&<><h3><Unlink size={17}/>值得补充的证据</h3><p>以下实体仅出现在一份资料中，点击后可以继续研究。</p>
        <div className="os-actions mt-3">{report.gaps.map(key=><button className="os-btn" key={key} onClick={()=>work.research(key)}>{key}</button>)}</div></>}
      {!!report.stale.length&&<h3>超过 90 天未复核</h3>}
      {report.stale.map(d=><button className="os-related" key={d.id} onClick={()=>work.open(d.id)}>{d.title}<span>{d.reviewedAt?'上次复核于':'收藏于'} {prettyDate(d.reviewedAt??d.createdAt)} · 打开核对</span></button>)}
    </section>}
  </div>
}
