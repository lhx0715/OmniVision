import { z } from 'zod'
import { sourceSchema } from '@shared/watch'
import { uid } from './db'
import type { Doc } from './types'
import { studyUrl, type Evidence, type Step, type StudyMode } from './researchSchema'
import { blendSemantic, diversify, inferTopic, isCritical, norm, retrieve } from './researchSearch'
import { newLinks, nextDirections } from './researchInsights'

export interface Preferences {
  web: boolean
  semantic: boolean
  analysis: boolean
  mode: StudyMode
  depth: number
}

const analysisResult = z.object({
  findings: z.array(z.object({
    quote:z.string().min(4).max(180),source:z.number().int().positive(),analysis:z.string().min(1).max(260),challenge:z.boolean(),
  })).max(5),
  links:z.array(z.object({
    quote:z.string().min(4).max(180),source:z.number().int().positive(),
    from:z.string().min(1).max(60),to:z.string().min(1).max(60),relation:z.string().min(1).max(45),
  })).max(5),
  questions:z.array(z.string().min(1).max(90)).max(4),
})
const semanticResult = z.object({
  scores:z.array(z.number().finite().min(-1.01).max(1.01)).max(24), backend:z.string().optional(),
})

async function fetchJson(url:string, signal:AbortSignal, body?:unknown) {
  signal.throwIfAborted()
  const combined = AbortSignal.any([signal,AbortSignal.timeout(body ? 33000 : 12000)])
  const response = await fetch(url,{
    signal:combined,cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
    ...(body && {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),
  })
  if (!response.ok) throw Error('provider unavailable')
  const json = await response.json()
  combined.throwIfAborted()
  return json as unknown
}

async function references(query:string, signal:AbortSignal):Promise<Evidence[]> {
  const data = await fetchJson('/api/search/references?' + new URLSearchParams({q:query.slice(0,200)}), signal)
  const {sources} = z.object({sources:z.array(z.unknown()).max(8)}).parse(data)
  const clean = sources.flatMap(item=>{
    const row = sourceSchema.safeParse(item)
    return row.success && row.data.snippet?.trim() && studyUrl(row.data.url) ? [row.data] : []
  })
  return clean.map(s=>({
    kind:'external', url:s.url, title:s.title, excerpt:s.snippet.trim().slice(0,600), challenge:isCritical(s.snippet),
  }))
}

function nextRound(first:string, root:string, previous:Step, round:number, total:number) {
  if (round === total) return {
    topic:root, question:(first.slice(0,244) + ' 有哪些反例、争议、局限或不同口径？'), challenge:true,
  }
  const lead = previous.leads.find(l=>norm(l.target) !== norm(previous.topic)) ?? previous.leads[0]
  return {topic:lead?.target || root, question:lead?.text || (root.slice(0,120) + '的关键时间线和相关实体'),challenge:false}
}

export async function studyQuestion(
  question:string, docs:Doc[], parent:Step | undefined, topic:string,
  prefs:Preferences, signal:AbortSignal, progress:(message:string)=>void, complete:(step:Step)=>Promise<void>,
) {
  signal.throwIfAborted()
  const root = topic || inferTopic(question, docs, parent?.topic)
  // Public queries are built only from what the user typed. Never send names mined from private notes to a web engine.
  const webRoot = inferTopic(question,[])
  const rounds = prefs.mode === 'deep' ? Math.max(2,Math.min(4,prefs.depth)) : 1
  const read = new Set<string>()
  let previous = parent
  for (let round=1; round<=rounds; round++) {
    signal.throwIfAborted()
    const q = round === 1 ? {question,topic:root,challenge:prefs.mode === 'challenge'} :
      nextRound(question,root,previous,round,rounds)
    const status = (stage:string) => progress((rounds > 1 ? '第 ' + round + ' / ' + rounds + ' 轮 · ' : '') + stage)
    status('查找个人资料')
    const step:Step = {
      id:uid(),parent:previous?.id ?? null, at:Date.now(),mode:prefs.mode,question:q.question,
      topic:q.topic, evidence:[],findings:[],proposals:[],gaps:[],leads:[],warnings:[],methods:['本地 BM25 + 近义词'],
    }
    const ranked = await retrieve(q.question,q.topic,docs,q.challenge,prefs.semantic,signal)
    let hits = ranked
    if (prefs.semantic && ranked.length) {
      status('比较向量相似度')
      const selected = diversify(ranked,24)
      try {
        const data = semanticResult.parse(await fetchJson('/api/research/semantic', signal, {
          consent:true, question:q.question, passages:selected.map(s=>s.evidence.excerpt),
        }))
        hits = blendSemantic(selected,data.scores)
        step.methods.push(data.backend === 'pgvector' ? '向量重排 · pgvector' : '向量重排')
      } catch {
        signal.throwIfAborted()
        step.warnings.push('向量服务不可用，已按关键词和近义词排序。')
      }
    }
    let external: Evidence[] = []
    if (prefs.web) {
      status('查找公开摘要')
      try {
        const suffix = q.challenge ? ' 争议 反例' : round === 1 ? '' : round === 2 ? ' 历史' : ' 数据'
        external = await references(webRoot + suffix,signal)
        if (!external.length && round===1 && webRoot!==question) external = await references(question,signal)
        if (!external.length) step.warnings.push('公开来源未返回可用摘要。')
        if (q.challenge) external.sort((a,b)=>Number(b.challenge)-Number(a.challenge))
        step.methods.push('公开资料')
      } catch {
        signal.throwIfAborted()
        step.warnings.push('公开资料暂时不可用，已保留本地结果。')
      }
    }

    const seen = (e:Evidence) => Number(read.has(norm(e.excerpt)))
    if (round > 1 && !q.challenge) {
      hits.sort((a,b)=>seen(a.evidence) - seen(b.evidence))
      external.sort((a,b)=>seen(a)-seen(b))
    }
    const local = diversify(hits,external.length ? 5 : 7).map(h=>h.evidence)
    // A saved excerpt and its identical copy online count as one source, not corroboration.
    const texts = new Set(local.map(e=>norm(e.excerpt)))
    const unique = external.filter(e=>{
      const key = norm(e.excerpt)
      if (texts.has(key)) return false
      texts.add(key)
      return true
    })
    step.evidence = [...local,...unique.slice(0,Math.min(5,10-local.length))]
    const repeated = round > 1 && step.evidence.length > 0 && step.evidence.every(e=>seen(e))
    for (const e of step.evidence) read.add(norm(e.excerpt))
    status('核对引文与拓展方向')
    let questions:string[] = []
    if (prefs.analysis && step.evidence.length) {
      status('等待模型分析')
      try {
        const result = analysisResult.parse(await fetchJson('/api/research/analyze',signal,{
          consent:true, mode:q.challenge ? 'challenge' : prefs.mode, question:q.question,
          passages:step.evidence.map(e=>e.excerpt),
        }))
        for (const f of result.findings) {
          if (step.evidence[f.source-1]?.excerpt.includes(f.quote)) {
            step.findings.push({analysis:f.analysis,source:f.source,quote:f.quote,challenge:f.challenge})
          }
        }
        const supported = result.links.filter(l=>l.from!==l.to && l.quote.includes(l.from) &&
          l.quote.includes(l.to) && step.evidence[l.source-1]?.excerpt.includes(l.quote))
        if (!step.findings.length && !supported.length) throw Error('missing source')
        step.proposals = supported.map(l=>({
          from:l.from,to:l.to,relation:l.relation,source:l.source,quote:l.quote,inferred:true,
        }))
        questions = result.questions
        step.methods.push('模型分析')
      } catch {
        signal.throwIfAborted()
        step.warnings.push('未获得可核对的模型分析，已保留资料原文。')
      }
    }
    step.proposals = newLinks(step.evidence,docs,step.proposals)
    Object.assign(step,nextDirections(step,docs,questions))
    if (repeated) step.gaps.unshift('本轮没有找到新的片段，请补充不同来源。')
    signal.throwIfAborted()
    await complete(step)
    previous = step
    if (!step.evidence.length && !prefs.web) break
    if (round < rounds) await new Promise(resolve=>setTimeout(resolve,100))
  }
}
