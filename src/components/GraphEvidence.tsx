import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { accountJson } from '@/lib/accountApi'
import { CARD_META, type KnowledgeItem } from '@/lib/cardMeta'
import LibraryCardDetail from './LibraryCardDetail'

// Load the original cards only when requested. A large graph response stays lightweight.
export default function GraphEvidence({ids}:{ids?:string[]}) {
  const [page,setPage]=useState(-1)
  const [items,setItems]=useState<KnowledgeItem[]>()
  const [current,open]=useState<KnowledgeItem>()
  const [error,warn]=useState(false)
  const chunk=6
  const query=new URLSearchParams((ids??[]).slice(page*chunk,(page+1)*chunk).map(id=>['ids',id])).toString()
  useEffect(()=>{
    if(page<0||!query)return
    const controller=new AbortController()
    setItems(undefined)
    warn(false)
    void accountJson<{items:KnowledgeItem[]}>('/api/library?'+query,{signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted)setItems(data.items)})
      .catch(()=>{if(!controller.signal.aborted)warn(true)})
    return ()=>controller.abort()
  },[page,query])
  if(!ids?.length)return null
  return <section className="text-xs my-3">
    <button className="text-emerald-300" aria-expanded={page>=0} onClick={()=>setPage(page<0?0:-1)}>
      {page<0?'查看':'收起'}来源卡片 · {ids.length}
    </button>
    {page>=0&&<div className="mt-2">
      {error?<p role="alert">暂时无法打开来源，请收起后重试。</p>:!items?<p role="status">正在加载…</p>:!items.length?
        <p>原卡片已移除，请刷新图谱。</p>:items.map(item=><button key={item.id} onClick={()=>open(item)}
          className="block w-full text-left text-slate-200 py-2 truncate border-b border-white/10 hover:text-emerald-300">
          {item.entityName} · {CARD_META[item.cardType]?.label}
          <span className="block text-xs mt-1 text-slate-400">{new Date(item.savedAt).toLocaleDateString()} · {item.sources?.length??0} 条参考链接</span>
        </button>)}
      {ids.length>chunk&&<div className="flex gap-4 mt-2">
        <button disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
        <button disabled={(page+1)*chunk>=ids.length} onClick={()=>setPage(page+1)}>下一页</button>
      </div>}
    </div>}
    {current&&createPortal(<LibraryCardDetail item={current} onClose={()=>open(undefined)}/>,document.body)}
  </section>
}
