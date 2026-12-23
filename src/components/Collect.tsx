import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BookPlus, Check } from 'lucide-react'
import { useOmniVisionStore } from '@/store/omnivision'
import type { CardType,CardData } from '@/types'
import type { KnowledgeItem } from '@/lib/cardMeta'
import type { Source, Draft } from '@/workbench/types'

export default function Collect({type, data, reference, cloud}: {cloud?:KnowledgeItem;type?:CardType;data?:CardData;reference?:Source}) {
  const [status,setStatus] = useState<'ready'|'busy'|'saved'|'exists'|'error'>('ready')
  const [id,setId] = useState('')
  const save = async () => {
    const s = useOmniVisionStore.getState()
    setStatus('busy')
    try {
      const {collect} = await import('@/workbench/db')
      let draft:Draft
      if (cloud) {
        const { cloudDraft } = await import('@/workbench/capture')
        draft=cloudDraft(cloud)
      } else if (reference) {
        draft = { title:reference.title,text:reference.title+'\n'+(reference.snippet || reference.url),
          kind:'web',sources:[reference],entities:[reference.title.slice(0,255)],folder:'公开资料' }
      } else {
        const { reportDraft } = await import('@/workbench/capture')
        const both = [{query:s.compareMode?s.compareQueryA:s.query, cards:s.cards, entityType:s.entityType, sources:s.sources}]
        if (s.compareMode) both.push({query:s.compareQueryB,cards:s.cardsB,entityType:s.entityTypeB,sources:s.sourcesB})
        draft=reportDraft(type ? both.filter(section=>section.cards[type]===data).map(section=>({...section,cards:{[type]:data}})) : both,
          {type,summary:type?'':s.compareSummary,generated:s.generatedAt,demo:s.engineMode==='mock',stale:s.cacheStatus==='stale'})
      }
      const saved=await collect(draft)
      setId(saved.doc.id)
      setStatus(saved.inserted?'saved':'exists')
    } catch {setStatus('error')}
  }
  if (id) return <Link className="report-action text-emerald-300" to={'/studio?doc='+encodeURIComponent(id)}><Check />{status==='exists'?'已在库中':'查看收藏'}</Link>
  const label = cloud?'复制到本机':reference?'收藏摘要':type?'收藏':'收藏报告'
  return <button className="report-action" disabled={status==='busy'} title="存入本机知识库" onClick={save}>
    <BookPlus/>{status==='error'?'保存失败，重试':status==='busy'?'保存中…':label}
  </button>
}
