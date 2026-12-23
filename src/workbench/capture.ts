import { blocks, type ReportSection } from '@/lib/exportReport'
import { isWebLink } from '@/lib/utils'
import type { Doc, Draft, LinkFact, Source } from './types'
import { CARD_META, type KnowledgeItem } from '@/lib/cardMeta'
import type { ExpNode, ExpEdge, ExpStep } from '@/store/explore'
import type { CardType } from '@/types'

export function reportDraft(sections: ReportSection[], options: {
  type?:CardType; summary?:string; origin?:string; demo?:boolean; stale?:boolean; generated?:number
}={}):Draft {
  const entities = new Set<string>()
  const sources = new Map<string,Source>()
  const facts:LinkFact[] = []
  const body:string[] = []
  const tag = options.type ? CARD_META[options.type].label : '全景报告'
  if (options.summary) body.push(options.summary)
  const captions:string[] = []
  for (const section of sections) {
    const {query,cards} = section
    const main=query.trim().slice(0,255)
    entities.add(main)
    for (const source of section.sources) {
      if (isWebLink(source.url)) sources.set(source.url,{title:(source.title || source.url).slice(0,500),url:source.url})
    }
    body.push(query)
    for (const block of blocks(section)) {
      body.push(block.title, ...block.rows.map(row=>row.filter(Boolean).join(' · ')))
    }
    if (cards.verdict && 'tags' in cards.verdict) {
      captions.push(cards.verdict.title)
      cards.verdict.tags?.forEach(t=>entities.add(t.slice(0,255)))
    }
    if (cards.timeline && 'events' in cards.timeline) for (const item of cards.timeline.events) {
      const to = item.title.trim().slice(0,255)
      if (to && to!==main) facts.push({from:main,to,relation:'时间线',date:String(item.year).slice(0,100),evidence:item.description})
    }
    if (cards.gameplay && 'relations' in cards.gameplay) {
      cards.gameplay.stakeholders?.forEach(p=>entities.add(p.name.slice(0,255)))
      for (const rel of cards.gameplay.relations ?? []) {
        facts.push({from:rel.from.slice(0,255),to:rel.to.slice(0,255),relation:rel.relation.slice(0,100),
          evidence:cards.gameplay.dynamics, inferred:!options.demo})
      }
    }
  }
  const title = sections.map(s=>s.query).join(' vs ')+' · '+tag
  const provenance = [options.demo ? '本地历史示例' : '收藏资料',options.stale && '已过期',
    options.generated && new Date(options.generated).toLocaleString('zh-CN')].filter(Boolean).join(' · ')
  return {title:title.slice(0,500),kind:options.type?'card':'report', text:body.join('\n')+'\n\n'+provenance,
    summary:(options.summary || captions.join(' / ') || body.slice(2,4).join(' ')).slice(0,500),
    originId:options.origin, sources:[...sources.values()],tags:[tag, ...(options.demo?['示例']:[])],
    entities:[...entities].filter(Boolean),relations:facts,folder:options.demo?'示例报告':'检索收藏'}
}
export function cloudDraft(item: KnowledgeItem & {sources?:Source[]}) {
  return reportDraft([{query:item.entityName,entityType:item.entityType,cards:{[item.cardType]:item.cardPayload},
    sources:item.sources || []}],{type:item.cardType,origin:'cloud:'+item.id})
}
export function stepDraft(step:ExpStep, nodes:ExpNode[], edges:ExpEdge[]): Draft {
  const names = new Map(nodes.map(n=>[n.id,n.label]))
  const relations:LinkFact[] = []
  for(const edge of edges.filter(e=>e.createdByStep===step.stepIndex)) {
    const from = names.get(edge.fromNodeId)
    const to = names.get(edge.toNodeId)
    if(from && to) relations.push({from:from.slice(0,255), to:to.slice(0,255), relation:edge.relation.slice(0,100),
      evidence:(step.answerSummary || step.question).slice(0,5000), inferred:true})
  }
  return {title:step.question.slice(0,500),text:[step.question,step.answerSummary, ...relations.map(e=>
    [e.from,e.relation,e.to].join(' → '))].filter(Boolean).join('\n\n'),
    entities:step.targetLabel ? [step.targetLabel.slice(0,255)]:[], summary:(step.answerSummary || '').slice(0,5000),
    sources:step.sources.filter(s=>s && isWebLink(s.url)).map(s=>({url:s.url,title:(s.title || s.url).slice(0,500)})), relations,kind:'explore',folder:'图谱探索'}
}

export function neighbors(doc:Doc, docs:Doc[]) {
  const terms = (d:Doc) => [...new Set([...d.entities, ...d.tags, ...d.relations.flatMap(r=>[r.from,r.to])])]
  const here = new Set(terms(doc).map(t=>t.toLowerCase()))
  return docs.filter(d=>doc.id!==d.id).map(other=>({doc:other,common:terms(other).filter(t=>here.has(t.toLowerCase()))}))
    .filter(hit=>hit.common.length).sort((a,b)=>b.common.length-a.common.length)
}

export const kinds = { note:'笔记',web:'网页',file:'文档',report:'报告',explore:'探索',card:'卡片' }
export function prettyDate(stamp:number){return new Date(stamp).toLocaleDateString('zh-CN', {year:'numeric',month:'short',day:'numeric'})}

export const subject=(d:Doc)=> d.entities[0] || d.relations[0]?.from || d.title.slice(0,255)
