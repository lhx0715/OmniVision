import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, BookOpen, Check, ChevronDown, CirclePlus, Clipboard, FileText, FileUp, FolderOpen, GitBranch, Link2, LoaderCircle, Network, NotebookPen, ScanText, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react'
import type { Doc, Draft, LinkFact, WorkProps } from './types'
import { accepted, extension, maxCharacters, media, readFile } from './ingestFiles'
import { analyze, draftTitle, termsFromInput } from './ingestText'
import { isWebLink } from '@/lib/utils'
import './ingest.css'

type Mode = 'file' | 'web' | 'note'
interface Entry {
  id: number
  mode: Mode
  title: string
  text: string
  source: string
  folder: string
  summary: string
  tags: string
  entities: string
  relations: LinkFact[]
  prepared: boolean
  model: boolean
}

let serial = 0
function initial(mode: Mode, source = ''): Entry {
  return { id: ++serial, mode, title:'', text:'', source, folder:'', summary:'', tags:'', entities:'', relations:[], prepared:false, model:false }
}

function prepared(entry: Entry, docs: Doc[], data?: ReturnType<typeof analyze>): Entry {
  const title = draftTitle(entry.title, entry.text)
  const meta = data || analyze(title, entry.text, docs)
  return {
    ...entry, title, prepared:true, model:!!data, folder:entry.folder || meta.folder,
    tags:meta.tags.join('，'), entities:meta.entities.join('，'), summary:meta.summary, relations:meta.relations,
  }
}

const modes = [
  {id:'file', label:'本地文件', icon:FileUp}, {id:'web', label:'网页链接', icon:Link2}, {id:'note', label:'新建笔记', icon:NotebookPen},
] as const
const errorText = (e: unknown) => e instanceof Error && /\p{Script=Han}/u.test(e.message) ? e.message : '无法处理此内容，请检查格式或直接粘贴正文。'

async function api<T>(route: string, body: unknown, signal: AbortSignal): Promise<T> {
  const res = await fetch('/api/ingest/' + route, {
    method:'POST', signal: AbortSignal.any([signal, AbortSignal.timeout(36000)]),
    headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
  })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new Error(data?.error || '导入服务暂不可用，请稍后重试。')
  return data
}

function FormField({title, extra, children}: {title:string; extra?: ReactNode; children:ReactNode}) {
  return <label className="in-field"><span>{title}<small>{extra}</small></span>{children}</label>
}

export default function Import({ docs, add, open, topic, notify, atlas, research }: WorkProps) {
  const [mode, changeMode] = useState<Mode>(topic ? 'web' : 'file')
  const [notes, setNotes] = useState<Entry[]>(() => [initial('web', topic), initial('note')])
  const [fileId, setFileId] = useState<number>(0)
  const [address, setAddress] = useState(topic)
  const [caps, setCaps] = useState({transcribe:false, organize:false, mediaLimit:24})
  const [consent, setConsent] = useState(false)
  const [stage, setStage] = useState('')
  const [problems, setProblems] = useState<string[]>([])
  const [drag, setDrag] = useState(false)
  const [receipt, setReceipt] = useState<{saved: Doc; count:number; duplicates: number} | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const busy = useRef<AbortController | null>(null)
  const reader = useRef<HTMLTextAreaElement>(null)
  const current = notes.find(d => mode === 'file' ? d.id === fileId : d.mode === mode)
  const queue = notes.filter(d => d.mode === 'file')
  const pending = Boolean(stage)
  const duplicate = current?.text.trim() && docs.find(doc => doc.text === current.text.trim())
  const folders = [...new Set(docs.map(doc => doc.folder).filter(Boolean))]
  const entities = termsFromInput(current?.entities || '')
  const linked = current?.prepared ? docs.filter(doc => doc.entities.some(e => entities.includes(e))).slice(0,3) : []

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/ingest/capabilities', { signal:controller.signal }).then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.mediaLimit) setCaps(data) }).catch(() => {})
    return () => { controller.abort(); busy.current?.abort() }
  }, [])

  function select(next: Mode) {
    changeMode(next)
    setProblems([])
    setReceipt(null)
  }

  function update(patch: Partial<Entry>) {
    if (!current) return
    setReceipt(null)
    setNotes(list => list.map(d => d.id === current.id ? {...d, ...patch} : d))
  }

  function relation(i: number, patch?: Partial<LinkFact>) {
    update({relations: patch ? current.relations.map((r,j) => j === i ? {...r,...patch} : r)
      : current.relations.filter((_,j) => i !== j)})
  }

  async function task(label: string, action: (signal: AbortSignal) => Promise<void>) {
    if (busy.current) return
    const controller = new AbortController()
    busy.current = controller
    setReceipt(null)
    setStage(label)
    setProblems([])
    try { await action(controller.signal) }
    catch (e) { if (!controller.signal.aborted) setProblems([errorText(e)]) }
    finally { busy.current = null; setStage('') }
  }

  function files(list: File[]) {
    if (!list.length || pending) return
    changeMode('file')
    if (queue.length + list.length > 16) { setProblems(['一次最多处理 16 个文件，请先保存队列中的资料。']); return }
    void task('正在准备文件', async signal => {
      for (const [index,file] of list.entries()) {
        signal.throwIfAborted()
        const show = (value: string) => { if (!signal.aborted) setStage((index + 1) + ' / ' + list.length + '  ·  ' + value) }
        show('读取 ' + file.name)
        try {
          if (media.includes(extension(file)) && (!caps.transcribe || !consent)) {
            throw new Error(caps.transcribe ? '请先勾选允许上传转录，再选择文件。' : '需配置转录服务，可先导入 SRT 或 VTT 字幕。')
          }
          const text = (await readFile(file, { signal, progress: show, transcribe:consent && caps.transcribe, mediaLimit:caps.mediaLimit })).trim()
          signal.throwIfAborted()
          if (text.length > maxCharacters) throw new Error('正文超过 200 万字，请拆分文件。')
          if (!text || text.includes(String.fromCharCode(0))) throw new Error('没有提取到可阅读的正文。')
          const entry = prepared({...initial('file'), text, title:file.name.replace(/\.[^.]+$/, '')}, docs)
          setNotes(prev => [...prev, entry])
          setFileId(prev => prev || entry.id)
        } catch (e) {
          if (!signal.aborted) setProblems(prev => [...prev, file.name + ' · ' + errorText(e)])
        }
      }
    })
  }

  useEffect(() => {
    if (mode !== 'file' || pending) return
    const pasteImage = (event: ClipboardEvent) => {
      const images = Array.from(event.clipboardData?.files || []).filter(file => file.type.startsWith('image/'))
      if (!images.length || (event.target as HTMLElement)?.matches('input,textarea')) return
      event.preventDefault()
      files(images)
    }
    window.addEventListener('paste', pasteImage)
    return () => window.removeEventListener('paste', pasteImage)
  })

  function readArticle() {
    if (!isWebLink(address)) { setProblems(['请输入有效的 HTTP 或 HTTPS 网址。']); return }
    if (current?.text && !window.confirm('读取网页会替换这份未保存的草稿，继续吗？')) return
    void task('正在提取正文', async signal => {
      const data = await api<{url:string;title:string;text:string}>('article', {url:address.trim()}, signal)
      signal.throwIfAborted()
      setAddress(data.url)
      update(prepared({...initial('web', data.url), id:current.id, title:data.title, text:data.text}, docs))
    })
  }

  function organize() {
    if (!current?.text.trim()) return
    setProblems([])
    update(prepared(current, docs))
  }

  async function suggest() {
    if (!window.confirm('将标题和正文前 10,000 字发送到已配置的模型进行整理，成功后会替换本地建议。继续吗？')) return
    await task('模型整理中', async signal => {
      const data = await api<ReturnType<typeof analyze>>('organize', {
        title:current.title, text:current.text.slice(0,10000), consent:true,
      }, signal)
      signal.throwIfAborted()
      update(prepared(current, docs, data))
    })
  }

  function discard(id: number) {
    const entry = notes.find(d => d.id === id)
    if (entry?.text && !window.confirm('放弃这份未保存的草稿吗？')) return
    setNotes(prev => entry.mode === 'file' ? prev.filter(d => d.id !== id) : prev.map(d => d.id === id ? initial(entry.mode) : d))
    if (fileId === id) setFileId(queue.find(d => d.id !== id)?.id || 0)
    if (entry.mode === 'web') setAddress('')
    setProblems([])
  }

  async function save(items: Entry[]) {
    const preparedDocs: Draft[] = []
    const invalid = (entry: Entry, message: string) => {
      if (entry.mode === 'file') setFileId(entry.id)
      setProblems([message])
    }
    for (const entry of items) {
      if (!entry.text.trim()) return invalid(entry, '正文不能为空。')
      const item = entry.prepared ? entry : prepared(entry, docs)
      const source = (item.mode === 'web' ? address : item.source).trim()
      if (source && !isWebLink(source)) return invalid(item, '原文地址需使用有效的 HTTP 或 HTTPS 链接。')
      const title = draftTitle(item.title, item.text)
      const tags = termsFromInput(item.tags)
      const names = termsFromInput(item.entities)
      if (tags.length > 100 || tags.some(t => t.length > 100)) return invalid(item, '请将标签控制在 100 项以内，每项不超过 100 字。')
      if (names.length > 500 || names.some(t => t.length > 255)) return invalid(item, '请将实体控制在 500 项以内，每项不超过 255 字。')
      const relations = item.relations.map(r => ({
        ...r, from:r.from.trim(), to:r.to.trim(), relation:r.relation.trim(),
        url:source || undefined, evidence:r.evidence?.trim() || undefined,
      }))
      if (relations.some(r => !r.from || !r.to || !r.relation || r.from === r.to)) return invalid(item, '请核对每条关系的主体、谓语和客体，或移除不需要的关系。')
      if (relations.some(r => r.evidence && !item.text.includes(r.evidence))) return invalid(item, '正文已更改，请重新整理或移除找不到依据的关系。')
      preparedDocs.push({
        kind:item.mode, title, text:item.text, folder:item.folder.trim(), summary:item.summary.trim(),
        sources:source ? [{title, url:source}] : [], tags, entities:names, relations,
      })
    }
    await task('存入知识库', async () => {
      const seen = new Set(docs.map(doc => doc.id))
      const stored: Doc[] = []
      let duplicates = 0
      for (const draft of preparedDocs) {
        const doc = await add(draft)
        if (seen.has(doc.id)) duplicates++
        else stored.push(doc)
        seen.add(doc.id)
        if (!stored.length) setReceipt({saved:doc, count:0, duplicates})
      }
      const ids = items.map(item => item.id)
      setNotes(prev => prev.filter(d => !ids.includes(d.id) || d.mode !== 'file')
        .map(d => ids.includes(d.id) ? initial(d.mode) : d))
      if (ids.includes(fileId)) setFileId(queue.find(d => !ids.includes(d.id))?.id || 0)
      if (mode === 'web') setAddress('')
      if (stored.length) setReceipt({saved:stored[0], count:stored.length, duplicates})
      notify(`已收藏 ${stored.length} 份资料${duplicates ? '，跳过重复 ' + duplicates + ' 份' : ''}`)
    })
  }

  const picker = <>
    <input type="file" ref={input} hidden aria-label="选择导入文件" accept={accepted.map(ext => '.' + ext).join(',')} multiple
      onChange={e => { files(Array.from(e.target.files ?? [])); e.target.value = '' }}/>
    <button className={'in-drop' + (drag ? ' is-drag' : '') + (queue.length ? ' compact' : '')} type="button"
      disabled={pending} onClick={() => input.current?.click()}
      onDragOver={e => { e.preventDefault(); setDrag(true) }}
      onDragLeave={() => setDrag(false)}
      onDrop={e => { e.preventDefault(); setDrag(false); files(Array.from(e.dataTransfer.files)) }}>
      <FileUp size={23}/><strong>{queue.length ? '继续添加文件' : '选择或拖入文件'}</strong>
      {!queue.length && <span>可多选 · 每批最多 16 份 · 文档每份不超过 32 MB</span>}
    </button>
    {!queue.length && <div className="in-formats">
      <p><FileText/>文档 <span>PDF、DOCX、Markdown、TXT、CSV</span></p>
      <p><ScanText/>图片 <span>中英文 OCR · 可直接粘贴截图</span></p>
      <p><Clipboard/>字幕 <span>SRT、VTT · 保留时间标记</span></p>
    </div>}
    <details className="in-media" open={consent || undefined}>
      <summary><ChevronDown size={15}/>音视频转录 · {caps.transcribe ? '可用' : '未配置'}</summary>
      {caps.transcribe ? <label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}/>
        允许将本次选择的音视频上传至服务器和已配置的转录服务。支持 MP3、MP4、M4A、WAV、WebM、OGG、FLAC，单个不超过 {caps.mediaLimit} MB。</label>
        : <p>需要在服务端设置 TRANSCRIPTION_BASE_URL 并重启。也可以导入已有的字幕文件。</p>}
    </details>
    {!!queue.length && <div className="in-queue" aria-label="待导入文件">
      {queue.map(d => <button key={d.id} type="button" aria-pressed={fileId === d.id}
        onClick={() => { setFileId(d.id); setReceipt(null) }}>{d.title || '未命名'}</button>)}
    </div>}
  </>

  return <section className="ingest" aria-label="导入资料">
    <div className="in-bar">
      <div role="group" aria-label="导入方式" className="in-tabs">{modes.map(({id, label, icon:Icon}) =>
        <button type="button" key={id} aria-pressed={id === mode} disabled={pending} onClick={() => select(id)}>
          <Icon size={16}/>{label}{id === 'file' && queue.length > 0 && ' ' + queue.length}
        </button>)}
      </div>
      <span><ShieldCheck size={15}/>文档与图片在浏览器内解析</span>
    </div>
    {stage && <div className="in-message" role="status"><LoaderCircle size={17} className="animate-spin"/>{stage}
      {stage !== '存入知识库' && <button onClick={() => busy.current?.abort()}>停止</button>}
    </div>}
    {!!problems.length && <div className="in-message problem" role="alert">
      <div>{problems.map((message,i) => <p key={i}>{message}</p>)}</div>
      <button aria-label="关闭提示" onClick={() => setProblems([])}><X size={16}/></button>
    </div>}
    {receipt && <div className="in-message" role="status"><Check size={17}/>
      <div>{receipt.count ? '已存入 ' + receipt.count + ' 份资料' : '已有相同资料'}{receipt.duplicates ? '，跳过 ' + receipt.duplicates + ' 份重复内容' : ''}</div>
      <button onClick={() => open(receipt.saved.id)}>查看资料</button>
      <button onClick={() => atlas(receipt.saved.entities[0] || receipt.saved.title)}>图谱</button>
      <button onClick={() => research(receipt.saved.title)}>追问</button>
    </div>}
    <div className="in-columns">
      <fieldset className="in-panel" disabled={pending}>
        <h3><FolderOpen size={18}/>{mode === 'file' ? '文件内容' : mode === 'web' ? '网页正文' : '记录想法'}
          {current?.text && <button type="button" className="in-aside" onClick={() => discard(current.id)}><Trash2 size={14}/>放弃草稿</button>}
        </h3>
        {mode === 'file' && picker}
        {mode === 'web' && <>
          <form className="in-address" onSubmit={e => { e.preventDefault(); readArticle() }}>
            <input type="url" aria-label="公开网页地址" placeholder="https://…" maxLength={4096} value={address}
              onChange={e => setAddress(e.target.value)}/>
            <button type="submit" disabled={!address.trim()} className="in-main">提取正文</button>
          </form>
          <p className="in-tip">服务器会请求公开网址，GitHub 项目会读取 README。无法提取时可直接粘贴正文，并保留来源链接。</p>
        </>}
        {current && <>
          <FormField title="标题" extra="可根据首行生成">
            <input placeholder="为这份资料命名" maxLength={500} value={current.title} onChange={e => update({title:e.target.value})}/>
          </FormField>
          {mode !== 'web' && <FormField title="原文链接" extra="可选">
            <input placeholder="https://…" type="url" maxLength={4096} value={current.source} onChange={e => update({source:e.target.value})}/>
          </FormField>}
          <FormField title="正文" extra={current.text.length.toLocaleString() + ' 字'}>
            <textarea className="in-body" ref={reader} placeholder="输入笔记、粘贴文章，或添加 Markdown 文本…" value={current.text}
              maxLength={maxCharacters} onChange={e => update({text:e.target.value, prepared:false})}/>
          </FormField>
          <div className="in-actions">
            <button type="button" className="in-main" disabled={!current.text.trim()} onClick={organize}>
              {current.prepared ? '重新整理' : '整理并预览'}<ArrowRight size={16}/>
            </button>
            {caps.organize && <button className="in-ghost" type="button" onClick={suggest} disabled={!current.text.trim()}>
              <Sparkles size={15}/>AI 整理
            </button>}
          </div>
          {duplicate && <div className="in-note">已有相同正文，不会重复保存。<button onClick={() => open(duplicate.id)}>查看原稿</button></div>}
        </>}
      </fieldset>
      <fieldset className="in-panel" disabled={pending}>
        <h3><BookOpen size={18}/>入库预览
          {current?.prepared && <span className="in-status">{current.model ? 'AI 建议' : '本地建议'}</span>}
        </h3>
        {!current?.prepared ? <div className="in-wait">
          <div className="in-preview-icon"><Network size={25}/></div>
          <strong>整理关键词，发现已有联系</strong>
          <p>{mode === 'file' && !current ? '选择文件后，' : '填写正文并点击「整理并预览」，'}这里会显示摘要、专题和图谱关系。核对后再保存。</p>
          <p>仅保存提取的文字及来源，原始附件请自行留存。</p>
        </div> : <>
          <FormField title="专题" extra="可新建或选择">
            <input list="in-folders" value={current.folder} maxLength={100} placeholder="未分类" onChange={e => update({folder:e.target.value})}/>
            <datalist id="in-folders">{folders.map(f => <option key={f} value={f}/>)}</datalist>
          </FormField>
          <FormField title="摘要" extra="可修改">
            <textarea rows={4} maxLength={5000} value={current.summary} onChange={e => update({summary:e.target.value})}/>
          </FormField>
          <FormField title="标签" extra="逗号分隔">
            <input value={current.tags} onChange={e => update({tags:e.target.value})} placeholder="添加标签…"/>
          </FormField>
          <FormField title="图谱实体" extra="逗号分隔">
            <input value={current.entities} onChange={e => update({entities:e.target.value})} placeholder="人物、公司、事件…"/>
          </FormField>
          {!!linked.length && <p className="in-linked">与已有资料共享实体 · {linked.map(doc => doc.title).join('、')}</p>}
          <div className="in-rel-title"><GitBranch size={15}/>关系建议 · {current.relations.length}
            <button type="button" onClick={() => update({relations:[...current.relations,{from:'',to:'',relation:''}]})}><CirclePlus size={15}/>添加关系</button>
          </div>
          {current.relations.length > 0 && <p className="in-tip">自动提取的关系会标为推断。点击依据可定位原文，核对后可修正或移除。</p>}
          {current.relations.map((r,i) => <div key={i} className="in-relation">
            <div>
              <input aria-label={'主体 ' + (i+1)} maxLength={255} value={r.from} placeholder="主体" onChange={e => relation(i,{from:e.target.value})}/>
              <input aria-label={'关系 ' + (i+1)} maxLength={100} value={r.relation} placeholder="关系" onChange={e => relation(i,{relation:e.target.value})}/>
              <input aria-label={'客体 ' + (i+1)} maxLength={255} value={r.to} placeholder="客体" onChange={e => relation(i,{to:e.target.value})}/>
              <button aria-label={'移除关系 ' + (i+1)} onClick={() => relation(i)}><X size={15}/></button>
            </div>
            {r.inferred && r.evidence ? <button className="in-evidence" title="定位原文" onClick={() => {
              const pos = current.text.indexOf(r.evidence)
              if (pos < 0) return
              reader.current?.focus()
              reader.current?.setSelectionRange(pos, pos + r.evidence.length)
            }}>{r.evidence}</button> : <input aria-label={'依据 ' + (i+1)} placeholder="原文依据（可选）" value={r.evidence || ''}
              maxLength={5000} onChange={e => relation(i, {evidence:e.target.value})}/>}
          </div>)}
          <div className="in-actions">
            <button type="button" className="in-main" onClick={() => save([current])} disabled={!!duplicate}><Check size={16}/>存入知识库</button>
            {mode === 'file' && queue.length > 1 && <button type="button" className="in-ghost" onClick={() => save(queue)}>全部存入（{queue.length}）</button>}
          </div>
        </>}
      </fieldset>
    </div>
  </section>
}
