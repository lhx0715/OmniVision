import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArchiveRestore, Bell, BookOpen, Network, FlaskConical, Import as Upload, Cloud, HardDrive, X, Download, Search, FileUp, Lock, ArrowRight } from 'lucide-react'
import { db, add, edit, remove, bulkEdit, download, dump, parseBackup, restore, collect } from './db'
import type { WorkProps } from './types'
import { useAuthStore } from '@/store/auth'
import { cloudDraft } from './capture'
import { accountJson } from '@/lib/accountApi'
import { isStudy } from './researchSchema'
import { Shelf, Starter } from './Shelf'
import Reader, { Modal } from './Reader'
import './workspace.css'

const Atlas = lazy(()=>import('./Atlas'))
const Import = lazy(()=>import('./Import'))
const Research = lazy(()=>import('./Research'))
const Pulse = lazy(()=>import('./Pulse'))
const tabs = [
  ['','知识库',BookOpen],['atlas','知识图谱',Network],['research','研究助手',FlaskConical],['pulse','订阅与周报',Bell],['import','导入资料',Upload],
] as const

function Tools({close,notify}:{close:()=>void;notify:WorkProps['notify']}) {
  const [warning,warn]=useState('')
  const [file,setFile]=useState<ReturnType<typeof parseBackup>|null>(null)
  const [busy,setBusy]=useState(false)
  const user=useAuthStore(s=>s.user)
  async function run(task:()=>Promise<void>){
    warn('');setBusy(true)
    try{await task()}catch(e){warn(e instanceof SyntaxError?'请使用 OmniVision 导出的 JSON 备份。':e instanceof Error?e.message:'操作失败，请重试。')}
    finally{setBusy(false)}
  }
  async function cloud(){
    const data=await accountJson<{items:Parameters<typeof cloudDraft>[0][]}>('/api/library')
    let n=0
    await db.transaction('rw',db.docs,async()=>{
      for(const a of data.items) if ((await collect(cloudDraft(a))).inserted) n++
    })
    close();notify('已从账户复制 '+n+' 条收藏，跳过 '+(data.items.length-n)+' 条已有资料。')
  }
  return <Modal title="数据与备份" close={close}>
    <h2>本机知识库</h2>
    <p className="os-hint">本机内容只保存在当前浏览器的这个网址下，所有使用该浏览器配置的人都能看到。切换设备、清除站点数据或更换端口前，请导出备份并妥善保管。</p>
    <div className="os-actions">
      <button className="os-btn solid" disabled={busy} onClick={()=>run(async()=>download('OmniVision-'+new Date().toISOString().slice(0,10)+'.json',await dump(),'application/json'))}><Download/>导出备份</button>
      <label className="os-btn cursor-pointer"><FileUp/>选择备份文件<input type="file" accept=".json,application/json" className="sr-only" disabled={busy}
        onChange={e=>{const input=e.currentTarget.files?.[0];e.target.value='';setFile(null);if(input) void run(async()=>{
          setFile(parseBackup(await input.text(),isStudy))
        })}}/></label>
    </div>
    {file&&<div className="os-detail">
      <p>备份含 {file.docs.length} 份资料、{file.sessions.length} 个研究会话和 {file.watches.length} 条本机订阅。保留现有记录，并暂停新导入的订阅。</p>
      <button className="os-btn mt-4" disabled={busy} onClick={()=>run(async()=>{const n=await restore(file);close();notify('已合并备份，新增 '+n+' 条记录。')})}>确认合并</button>
    </div>}
    <p className="os-hint">JSON 备份包含摘取的文本、图谱关系、研究会话和本机订阅。原始附件需自行保留。</p>
    {user&&<div className="os-detail"><h3>云端收藏</h3><p className="os-hint">将此账户的资料复制到当前浏览器，登出后仍会保留。后续编辑互相独立。</p>
      <div className="os-actions">
        <button className="os-btn" disabled={busy} onClick={()=>run(cloud)}><Cloud/>从云端复制收藏</button>
        <Link className="os-btn" to="/library">管理云端收藏</Link><Link className="os-btn" to="/graph-library">探索档案</Link>
      </div></div>}
    {warning&&<p className="os-warning" role="alert">{warning}</p>}
  </Modal>
}

export default function Workspace(){
  const docs=useLiveQuery(()=>db.docs.orderBy('updatedAt').reverse().toArray().catch(()=>null),[])
  const unread=useLiveQuery(()=>db.watches.toArray().then(rows=>rows.reduce((sum,w)=>sum+w.entries.filter(e=>e.foundAt>w.lastRead).length,0)).catch(()=>0),[])
  const user=useAuthStore(s=>s.user)
  const {tab=''}=useParams()
  const {state}=useLocation()
  const [params,setParams]=useSearchParams()
  const topic=typeof state?.topic==='string'?state.topic:params.get('topic')||''
  const [msg,message]=useState('')
  const [tools,settings]=useState(false)
  const [active,select]=useState<string|null>(params.get('doc'))
  const navigate=useNavigate()
  const notify=useCallback((text:string)=>message(text),[])
  const atlas=useCallback((topic='')=>navigate('/studio/atlas',{state:{topic}}),[navigate])
  const research=useCallback((topic:string)=>navigate('/studio/research',{state:{topic}}),[navigate])
  useEffect(()=>{if(msg){const timer=setTimeout(()=>message(''),4200);return()=>clearTimeout(timer)}},[msg])
  const page=tabs.find(t=>t[0]===tab)??tabs[0]
  useEffect(()=>{ document.title=page[1]+' · 全知视界'; window.scrollTo(0,0) },[page])
  const track=useCallback((name:string)=>navigate('/studio/pulse',{state:{topic:name.slice(0,160)}}),[navigate])
  const work:WorkProps={docs:docs||[], add,edit,bulkEdit,remove,open:select,notify,research,track,atlas,topic}
  const doc=docs?.find(d=>d.id===active)
  const close=()=>{select(null);if(params.has('doc'))setParams({},{replace:true})}
  return <div className="os">
    <header className="os-header"><div>
      <Link to="/" className="os-logo"><img src="/favicon.svg" alt="" width="32"/>OmniVision</Link>
      <nav aria-label="知识工作区">{tabs.map(([slug,title,Icon])=>
        <Link to={'/studio'+(slug?'/'+slug:'')} key={slug} aria-current={page[0]===slug?'page':undefined}>
          <Icon size={16}/>{title}{slug==='pulse'&&!!unread&&<i>{unread}</i>}
        </Link>)}</nav>
      <div className="os-actions">
        <Link title="返回全景检索" aria-label="返回全景检索" className="os-btn" to="/"><Search/><span>全景检索</span></Link>
        <button className="os-btn" aria-label="数据与备份" title="数据与备份" onClick={()=>settings(true)}><ArchiveRestore/><span>备份</span></button>
      </div>
    </div></header>
    <main className="os-main">
      <div className="os-title"><h1>{page[1]}</h1>
        <span><HardDrive size={15}/>本机 · {docs?.length??0} 份资料</span>
        {user&&<Link to="/library">云端收藏 <ArrowRight size={14}/></Link>}
      </div>
      {docs===null ? <p className="os-warning">无法访问本机数据库，请在浏览器中启用本站存储后重试。</p>:docs===undefined?<p role="status">正在打开本机知识库…</p>:
        <Suspense fallback={<p role="status" className="os-hint">正在加载…</p>}>
          {(tab==='atlas'||tab==='research')&&!docs.length&&<div className="os-actions mb-4"><Starter {...work}/><Link className="os-btn" to="/studio/import">导入自己的资料</Link></div>}
          {tab==='atlas'?<Atlas {...work} key={topic}/>:tab==='research'?<Research {...work} key={topic}/>:tab==='import'?<Import {...work} key={topic}/>:tab==='pulse'?<Pulse {...work} key={topic}/>:<Shelf work={work} create={()=>select('')}/>}
        </Suspense>}
      <datalist id="os-folders">{[...new Set(work.docs.map(d=>d.folder))].filter(Boolean).map(f=><option key={f} value={f}/>)}</datalist>
      {docs&&(doc||active==='')&&<Reader key={active} doc={doc} close={close} work={work}/>}
      {tools&&<Tools close={()=>settings(false)} notify={notify}/>}
      {msg&&<div role="status" className="os-toast">{msg}<button aria-label="关闭提示" onClick={()=>message('')}><X size={16}/></button></div>}
    </main>
    <footer className="os-foot"><Lock size={13}/>本机资料由浏览器保存，换设备前请备份。<button onClick={()=>settings(true)}>管理数据</button></footer>
  </div>
}
