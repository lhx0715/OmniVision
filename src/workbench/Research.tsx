import { useEffect, useMemo, useRef, useState } from 'react'
import { liveQuery } from 'dexie'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight, Bell, BookOpen, ChevronDown, ChevronRight, CornerUpLeft, Download, FilePlus2,
  GitBranch, Globe2, History, Network, Play, Plus, Search, ShieldQuestion, Sparkles, Square, Trash2, X,
} from 'lucide-react'
import type { WorkProps } from './types'
import { db, download } from './db'
import { ancestry, appendStep, isStudy, modeNames, type Proposal, type Step, type Study, type StudyMode } from './researchSchema'
import { studyQuestion, type Preferences } from './researchEngine'
import { studyMarkdown } from './researchReport'
import { candidateDraft, crossReference } from './researchInsights'
import { norm } from './researchSearch'
import './research.css'

const modes = [
  ['free', Search, '输入一个问题，或点选实体继续追问。'],
  ['guided', Sparkles, '从相关实体、材料空白和不同观点中寻找下一步。'],
  ['deep', Network, '逐轮查找原始资料、关联实体和反例，每轮独立保存。'],
  ['challenge', ShieldQuestion, '优先查找反例、局限与数据差异。请核对时间、主体和口径。'],
] as const
const defaults:Preferences = { mode:'free', depth:3, analysis:false, semantic:false, web:false }

export default function Research(props: WorkProps) {
  const { docs,notify } = props
  const topic = props.topic?.trim().slice(0,255) || ''
  const [prefs,setPrefs] = useState(defaults)
  const [cap,setCap] = useState<{semantic:boolean;analysis:boolean}>()
  const [folder,setFolder] = useState('')
  const [question,setQuestion] = useState(topic || '')
  const [target,setTarget] = useState(topic)
  const [study,setStudy] = useState<Study | null>(null)
  const [saved,setSaved] = useState<Study[]>([])
  const [busy,setBusy] = useState('')
  const [error,setError] = useState('')
  const [storageError,setStorageError] = useState('')
  const [branch,setBranch] = useState(false)
  const [showList,setShowList] = useState(false)
  const [options,setOptions] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const prompt = useRef<HTMLTextAreaElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const scope = useMemo(()=>folder ? docs.filter(d=>d.folder === folder) : docs,[docs,folder])
  const folders = useMemo(()=>Array.from(new Set(docs.map(d=>d.folder).filter(Boolean))),[docs])
  const entities = useMemo(()=>Array.from(new Set(scope.flatMap(d=>[...d.entities,...d.relations.flatMap(r=>[r.from,r.to])]))),[scope])
  const current = study?.steps.find(s=>s.id === study.head)
  const path = study ? ancestry(study) : []
  const enabled = prefs.analysis || prefs.web || prefs.semantic

  useEffect(()=>{
    const ac = new AbortController()
    fetch('/api/research/capabilities',{signal:ac.signal,cache:'no-store'}).then(r=>r.json())
      .then(c=>setCap({semantic:c.semantic === true,analysis:c.analysis === true})).catch(()=>{})
    const subscription = liveQuery(()=>db.sessions.orderBy('updatedAt').reverse().toArray()).subscribe({
      next: rows => setSaved(rows.flatMap(r=>isStudy(r.data) && r.data.id === r.id ? [r.data] : [])),
      error:()=>setStorageError('浏览器暂时无法访问研究记录，关闭页面前请导出报告。'),
    })
    return ()=>{ ac.abort(); controller.current?.abort(); subscription.unsubscribe() }
  },[])
  useEffect(()=>{
    controller.current?.abort()
    setStudy(null); setQuestion(topic || ''); setTarget(topic); setPrefs(defaults); setBranch(false)
  },[topic])

  function pick(text:string, entity?:string) {
    setQuestion(text); setTarget(entity || '')
    prompt.current?.focus({preventScroll:true})
    form.current?.scrollIntoView({block:'nearest'})
  }
  function select(s:Study|null) {
    if (controller.current) return
    setStudy(s); setError(''); setShowList(false); setBranch(false); setPrefs(defaults)
    pick('')
  }
  function jump(id:string) {
    if (controller.current || !study) return
    setStudy({...study,head:id}); setShowList(false); setBranch(false); setQuestion('');setTarget('')
    requestAnimationFrame(()=>result.current?.scrollIntoView({block:'nearest'}))
  }
  async function save(next:Study) {
    setStudy(next)
    try {
      await db.sessions.put({id:next.id,updatedAt:next.updatedAt,data:next})
      setStorageError('')
    } catch {
      setStorageError('自动保存失败。请导出报告，并检查浏览器存储空间。')
    }
  }
  async function remove(s:Study) {
    if (controller.current || !confirm('删除研究「'+s.title+'」及所有分支？已入库的资料会保留。')) return
    try {
      await db.sessions.delete(s.id)
      if (study?.id === s.id) select(null)
    } catch {setError('删除失败，请重试。')}
  }
  async function submit() {
    if (!question.trim() || controller.current) return
    if ((study?.steps.length ?? 0) + (prefs.mode === 'deep' ? prefs.depth : 1) > 100) {
      setError('每个研究最多 100 步。请减少轮数或新建研究。')
      return
    }
    if (!scope.length && !prefs.web) {setError('当前范围内没有资料。请先向知识库添加资料，或选择联网补充。'); return}
    const ac = new AbortController()
    controller.current = ac
    let latest = study
    setBusy('正在整理问题'); setError('')
    try {
      await studyQuestion(question.trim(),scope,current,target,prefs,ac.signal,setBusy,async step=>{
        ac.signal.throwIfAborted()
        latest = appendStep(latest,step)
        await save(latest)
      })
      ac.signal.throwIfAborted()
      setQuestion(''); setTarget(''); setBranch(false)
      requestAnimationFrame(()=>result.current?.scrollIntoView({block:'start'}))
    } catch(e) {
      if (ac.signal.aborted) setError('已停止研究，完成的步骤已保留。')
      else setError(e instanceof Error ? e.message : '无法完成研究，请重试。')
    } finally {
      if (controller.current === ac) {
        controller.current=null
        setBusy('')
        // New prompts and branches must not inherit permission to transmit private passages.
        setPrefs(previous=>({...previous,analysis:false,semantic:false,web:false}))
      }
    }
  }
  function mode(key:StudyMode) { setPrefs({...prefs,mode:key}) }
  const side = <>
    <div className="rs-row"><b><History/>研究记录</b><button disabled={!!busy} onClick={()=>select(null)}><Plus/>新建研究</button></div>
    {study && <div className="rs-track">
      <span>研究路径 · {path.length} 步</span>
      {study.steps.map((s,i)=>{
        const parent = study.steps.findIndex(p=>p.id === s.parent)
        return <button key={s.id} disabled={!!busy} onClick={()=>jump(s.id)} aria-current={current.id===s.id?'step':undefined}>
          <i>{i+1}</i><span>{parent>=0 && parent!==i-1 && <small>从第 {parent+1} 步分支</small>}{s.question}</span>
        </button>
      })}
    </div>}
    {!saved.length && <p className="rs-muted">每次提问后自动保存在本机，可随时回来继续。</p>}
    {saved.map(s=><div className="rs-row rs-record" key={s.id}>
      <button disabled={!!busy} onClick={()=>select(s)} aria-current={study?.id===s.id}>
        <span>{s.title}</span><small>{new Date(s.updatedAt).toLocaleDateString('zh-CN')} · {s.steps.length} 步</small>
      </button>
      <button disabled={!!busy} aria-label={'删除研究 '+s.title} onClick={()=>void remove(s)}><Trash2/></button>
    </div>)}
  </>
  return <div className="ov-research">
    <button className="rs-mobile" onClick={()=>setShowList(!showList)} aria-expanded={showList}>
      <History/>研究记录 · {saved.length}<ChevronDown/>
    </button>
    <aside className={showList?'rs-visible':''}>{side}</aside>
    <div className="rs-main">
      <form ref={form} onSubmit={e=>{e.preventDefault();void submit()}}>
        <div className="rs-modes" role="group" aria-label="探索模式">
          {modes.map(([key,Icon])=><button key={key} type="button" disabled={!!busy} onClick={()=>mode(key)}
            aria-pressed={prefs.mode===key}><Icon/>{modeNames[key]}</button>)}
        </div>
        <div className="rs-row rs-description">
          <span>{modes.find(m=>m[0]===prefs.mode)[2]}</span>
          {prefs.mode==='deep' && <select aria-label="研究轮数" disabled={!!busy} value={prefs.depth}
            onChange={e=>setPrefs({...prefs,depth:Number(e.target.value)})}>
            {[2,3,4].map(i=><option key={i} value={i}>{i} 轮</option>)}
          </select>}
        </div>
        {current && <div className="rs-context"><GitBranch/>{branch || study.steps.some(s=>s.parent===current.id)?'将从此处新建分支':'继续追问'} · {current.topic}
          <button type="button" disabled={!!busy} onClick={()=>select(null)} aria-label="清除研究上下文"><X/></button>
        </div>}
        <textarea ref={prompt} aria-label="研究问题" disabled={!!busy} maxLength={320} value={question}
          onChange={e=>{setQuestion(e.target.value);setTarget('');setError('')}}
          onKeyDown={e=>{if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {e.preventDefault();void submit()}}}
          placeholder={current?'继续追问，或选择下方推荐方向…':'想从你的资料中了解什么？'}/>
        <div className="rs-row rs-settings">
          <select aria-label="研究范围" disabled={!!busy} value={folder} onChange={e=>setFolder(e.target.value)}>
            <option value="">全部资料 · {docs.length}</option>{folders.map(f=><option key={f}>{f}</option>)}
          </select>
          <button type="button" disabled={!!busy} aria-expanded={options || enabled} onClick={()=>{if(enabled)setPrefs({...prefs,web:false,semantic:false,analysis:false});setOptions(!options && !enabled)}}>{enabled?<Globe2/>:<BookOpen/>}
            {enabled?'切回仅个人知识库':'仅个人知识库'}<ChevronDown/></button>
          {busy ? <button type="button" className="rs-primary" onClick={()=>controller.current?.abort()}><Square/>停止研究</button>:
            <button className="rs-primary" type="submit" disabled={!question.trim()}><Play/>{current?'继续研究':'开始研究'}</button>}
        </div>
        {(options || enabled) && <fieldset disabled={!!busy} className="rs-options" aria-label="研究来源">
          <label><input type="checkbox" checked={prefs.web} onChange={e=>setPrefs({...prefs,web:e.target.checked})}/>联网补充</label>
          <label><input type="checkbox" disabled={!cap?.semantic} checked={prefs.semantic} onChange={e=>setPrefs({...prefs,semantic:e.target.checked})}/>语义向量{!cap?.semantic && '（未配置）'}</label>
          <label><input type="checkbox" disabled={!cap?.analysis} checked={prefs.analysis} onChange={e=>setPrefs({...prefs,analysis:e.target.checked})}/>模型分析{!cap?.analysis && '（未配置）'}</label>
          <p>仅对此次研究生效。联网会把输入的问题或关键词发往公开来源。向量重排和模型分析会把各轮问题及选中范围内的相关片段发给对应服务，每轮分别最多 24 段和 10 段，可能产生费用。</p>
        </fieldset>}
        {busy && <p role="status" className="rs-progress">{busy}…</p>}
        {!!error && <p role="alert" className="rs-alert">{error}</p>}
        {!!storageError && <p role="alert" className="rs-alert">{storageError}</p>}
      </form>
      {!current && <section className="rs-panel rs-start">
        <h3><Network/>从知识库出发</h3>
        {scope.length ? <>
          <p className="rs-muted">选一个实体开始，或直接输入问题。默认在本机按关键词和近义词匹配原文。</p>
          <div className="rs-chips">{(entities.length?entities:scope.map(d=>d.title.slice(0,100))).slice(0,10).map((name,i)=>
            <button key={i} onClick={()=>pick(name,name)} disabled={!!busy}>{name}<ArrowUpRight/></button>)}</div>
        </>:<p className="rs-muted">先<Link to="/studio/import">导入资料<ArrowUpRight/></Link>，或从首页收藏报告。也可在上方「仅个人知识库」中勾选「联网补充」，直接检索公开资料。</p>}
      </section>}
      {current && <div ref={result} className="rs-output">
        <div className="rs-actions">
          <button disabled={!current.parent || !!busy} onClick={()=>jump(current.parent)}><CornerUpLeft/>回退一步</button>
          <button disabled={!!busy} onClick={()=>{setBranch(true);pick('')}}><GitBranch/>创建分支</button>
          <button disabled={!!busy} onClick={()=>props.atlas(current.topic)}><Network/>查看图谱</button>
          <button disabled={!!busy} onClick={()=>props.track(current.topic)}><Bell/>跟踪主题</button>
          <button onClick={()=>{download(study.title.slice(0,45)+' · 研究报告.md',studyMarkdown(study));notify('已导出当前分支的研究报告')}}>
            <Download/>导出研究报告</button>
        </div>
        {path.length>1 && <nav aria-label="研究路径" className="rs-steps">
          {path.map((s,i)=><button key={s.id} title={s.question} disabled={!!busy} aria-current={current.id===s.id?'step':undefined}
            onClick={()=>jump(s.id)}>{i+1} · {s.topic.slice(0,14)}{i<path.length-1 && <ChevronRight/>}</button>)}
        </nav>}
        <Answer key={current.id} {...props} step={current} folder={folder} suggest={pick} busy={!!busy}/>
      </div>}
    </div>
  </div>
}

interface AnswerProps extends WorkProps {
  step:Step; folder:string; suggest:(text:string,target:string)=>void; busy:boolean
}
function Answer(props:AnswerProps) {
  const {step,docs,suggest,open,busy} = props
  const [editor,setEditor] = useState<Proposal | null>(null)
  const [hidden,setHidden] = useState<number[]>([])
  const entries = step.evidence.map((e,i)=>({...e,source:i+1}))
  const counter = entries.filter(e=>e.challenge)
  const cross = crossReference(step)
  const first = (step.mode==='challenge' && counter[0]) || entries[0]
  function cite(n:number) {
    return <button className="rs-ref" aria-label={'查看引用 '+n} onClick={()=>{
      const ref = document.getElementById('research-source-'+n)
      ref?.focus({preventScroll:true});ref?.scrollIntoView({block:'center'})
    }}>[{n}]</button>
  }
  const directions = <section className="rs-panel">
    <h3><Sparkles/>推荐拓展方向</h3>
    <div className="rs-leads">
      {step.leads.map((l,i)=><button key={i} disabled={busy} onClick={()=>suggest(l.text,l.target)}>
        <span>{l.text}<small>{l.reason}</small></span><ArrowUpRight/>
      </button>)}
    </div>
  </section>
  const candidates = step.proposals.filter((p,i)=>!hidden.includes(i) &&
    !docs.some(d=>d.relations.some(r=>norm(r.from)===norm(p.from) && norm(r.to)===norm(p.to) && norm(r.relation)===norm(p.relation))))
  return <>
    <section className="rs-panel">
      <small>{modeNames[step.mode]} · {step.methods.join(' / ')}</small>
      <h2>{step.question}</h2>
      {step.warnings.map((s,i)=><p className="rs-alert" key={i}>{s}</p>)}
      {first ? <>
        <h4>原文摘答 · {first.provenance || (first.kind==='local'?'已有知识':'外部资料')}</h4>
        <p>{first.excerpt}{cite(first.source)}</p>
        {cross && <>
          <h4>推理分析 · 本地交叉核对</h4>
          <p>{cross.text}{cross.refs.map(n=><span key={n}>{cite(n)}</span>)}</p>
        </>}
        {step.findings.length>0 && <>
          <h4>推理分析 · 模型生成，请核对原文</h4>
          {step.findings.map((f,i)=><div key={i}>
            <p>{f.challenge && '反向分析 · '}{f.analysis}{cite(f.source)}</p>
            <small>依据「{f.quote}」</small>
          </div>)}
        </>}
        {counter.length>0 && <p className="rs-counter">可能的反例与局限 {counter.map(e=><span key={e.source}>{cite(e.source)}</span>)}</p>}
      </>:<p>当前资料不足以回答这个问题。</p>}
      {!!step.gaps.length && <div className="rs-gaps">
        <h4>知识缺口与核对事项</h4>
        {step.gaps.map((g,i)=><p key={i}>{g.split(/(\[\d+\])/g).map((part,k)=>
          /^\[\d+\]$/.test(part)?<span key={k}>{cite(Number(part.slice(1,-1)))}</span>:part)}</p>)}
      </div>}
    </section>
    {step.mode==='guided' && directions}
    {['local','external'].map(kind=>{
      const list = entries.filter(e=>e.kind===kind)
      return !!list.length && <section className="rs-panel" key={kind}>
        <h3>{kind==='local'?<BookOpen/>:<Globe2/>}{kind==='local'?'已有知识':'外部资料'} · {list.length}</h3>
        {list.map(e=>{
          const doc = docs.find(d=>d.id===e.docId)
          return <article tabIndex={-1} id={'research-source-'+e.source} key={e.source}>
            <h4>[{e.source}] {e.title} {e.provenance && <em>{e.provenance} </em>}{e.challenge && <em>待核对</em>}</h4>
            <blockquote>{e.excerpt}</blockquote>
            <div className="rs-actions">
              {doc && <button onClick={()=>open(doc.id)}>打开资料<ArrowUpRight/></button>}
              {e.url && <a target="_blank" rel="noreferrer noopener" href={e.url}>{e.kind==='local'?'相关来源':'查看原文'}<ArrowUpRight/></a>}
              {e.kind==='external' && <button onClick={async()=>{
                try {
                  await props.add({kind:'web', title:e.title, text:e.excerpt, sources:[{title:e.title,url:e.url,snippet:e.excerpt}],
                    folder:props.folder || '研究摘录', originId:'excerpt:'+e.url.slice(0,4000)})
                  props.notify('公开摘要和链接已保存在知识库')
                } catch { props.notify('保存失败，请检查本机存储。') }
              }}><FilePlus2/>收藏摘要</button>}
              {e.docId && !doc && <small>原资料已移除 · 仅保留研究快照</small>}
              {doc && !doc.text.includes(e.excerpt) && <small>原资料已更新 · 此处为研究快照</small>}
              <button onClick={()=>setEditor({source:e.source,from:step.topic,to:'',relation:'相关',quote:e.excerpt,inferred:true})}>
                <Plus/>提取关系</button>
            </div>
          </article>
        })}
      </section>
    })}
    {!!candidates.length && <section className="rs-panel">
      <h3><Network/>候选关系 · {candidates.length}</h3>
      <p className="rs-muted">逐条核对来源和新增实体。只有确认后，关系才会进入知识库与图谱。</p>
      {candidates.map(p=>{
        const i = step.proposals.indexOf(p)
        return <div key={i} className="rs-row rs-candidate">
          <span>{p.from} → {p.relation} → {p.to} {cite(p.source)}</span>
          <button onClick={()=>setEditor(p)}>预览并修改</button>
          <button aria-label={'本次忽略 '+p.to} onClick={()=>setHidden([...hidden,i])}><X/></button>
        </div>
      })}
    </section>}
    {step.mode!=='guided' && directions}
    {editor && <Review {...props} initial={editor} close={()=>setEditor(null)}/>}
  </>
}

function Review({step,initial,close,docs,add,notify,folder}:AnswerProps & {initial:Proposal;close:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [p,set] = useState(initial)
  const [where,setWhere] = useState(folder || '研究摘录')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const source = step.evidence[p.source-1]
  const names = new Set(docs.flatMap(d=>[...d.entities,...d.relations.flatMap(r=>[r.from,r.to])]).map(norm))
  const fresh = [p.from,p.to].filter(n=>n.trim() && !names.has(norm(n)))
  useEffect(()=>{
    const modal=ref.current
    modal.showModal()
    return ()=>modal.close()
  },[])
  async function confirmLink() {
    if (busy) return
    const clean = {...p,from:p.from.trim(),to:p.to.trim(),relation:p.relation.trim()}
    if (!clean.from || !clean.to || !clean.relation || norm(clean.from)===norm(clean.to)) {
      setError('请填写不同的起点、终点和具体的关系名称。');return
    }
    if (docs.some(d=>d.relations.some(r=>norm(r.from)===norm(clean.from)&&norm(r.to)===norm(clean.to)&&norm(r.relation)===norm(clean.relation)))) {
      setError('图谱中已有这条关系。');return
    }
    setBusy(true)
    try {
      await add(candidateDraft(clean,source,where.trim()))
      notify('关系与引文已保存在知识库');close()
    } catch(e) { setError(e instanceof Error?e.message:'保存失败，请重试。') }
    finally { setBusy(false) }
  }
  return <dialog ref={ref} className="rs-dialog" aria-label="预览新增关系" onCancel={close}>
    <div className="rs-row"><h3>预览新增关系</h3><button onClick={close} aria-label="关闭预览"><X/></button></div>
    <small>引用 [{p.source}] · {source.title}</small>
    <blockquote>{p.quote}</blockquote>
    {source.url && <a href={source.url} target="_blank" rel="noopener noreferrer">核对原文<ArrowUpRight/></a>}
    {(['from','relation','to'] as const).map((key,i)=><label key={key}>{['起点','关系','终点'][i]}
      <input maxLength={key==='relation'?100:255} value={p[key]} onChange={e=>set({...p,[key]:e.target.value})}/></label>)}
    <label>专题<input value={where} list="os-folders" maxLength={100} onChange={e=>setWhere(e.target.value)}/></label>
    <p className="rs-muted">{fresh.length?'新增节点 · '+fresh.join('、'):'复用已有节点'}</p>
    <label><input type="checkbox" checked={!p.inferred} onChange={e=>set({...p,inferred:!e.target.checked})}/>我已核实关系，否则标注为推断</label>
    {error && <p className="rs-alert" role="alert">{error}</p>}
    <button className="rs-primary" disabled={busy} onClick={()=>void confirmLink()}><FilePlus2/>确认入库</button>
  </dialog>
}
