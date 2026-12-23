import type { Doc, Draft } from './types'
import type { Step, Lead, Evidence, Proposal } from './researchSchema'
import { norm } from './researchSearch'

const keyOf = (from:string, relation:string, to:string) => JSON.stringify([norm(from),norm(relation),norm(to)])
const verbs = '创办了?|创立了?|创建了?|成立了?|投资了?|收购了?|创始人是|推出了?|发布了?|开发了?|持有|加入了?|领导了?|任职于|参与了?|推动了?|促成了?|导致了?|引发了?|依赖于?|支持|反对|属于|影响了?|位于|隶属于|来自|发明了?|提出了?|撰写了?|创作了?|担任|合作开发了?'
const triple = new RegExp('(?:^|[，,。；;：:、\\s])([a-zA-Z0-9·\\p{Script=Han}-]{2,22}?)(?:于?\\d{4}年|曾|在\\d{4}年)?(' + verbs + ')[《「“]?([a-zA-Z0-9·\\p{Script=Han}-]{2,28})', 'gu')
const disallow = /未曾|并非|没有|无法|不会|不曾|不能|否认|不支持|不导致|未能|不一定|可能|传闻|是否|尚未/

export function newLinks(evidence:Evidence[], docs:Doc[], model:Proposal[] = []) {
  const known = new Set(docs.flatMap(doc => doc.relations.map(r=>keyOf(r.from,r.relation,r.to))))
  const out:Proposal[] = []
  function add(p:Proposal) {
    const key = keyOf(p.from,p.relation,p.to)
    if (!p.from || !p.to || !p.relation || norm(p.from) === norm(p.to) || known.has(key) || out.length >= 7) return
    if (!evidence[p.source-1]?.excerpt.includes(p.quote) || !p.quote.includes(p.from) || !p.quote.includes(p.to)) return
    known.add(key)
    out.push(p)
  }
  model.forEach(add)
  evidence.forEach(({excerpt,docId},i) => {
    const doc = docs.find(d => d.id === docId)
    const names = new Set(doc?.entities ?? [])
    if (!disallow.test(excerpt)) {
      for (const m of excerpt.matchAll(triple)) {
        const from = m[1].replace(/^(?:例如|随后|后来|据报道)/, '')
        if (!from || /[没不未否或将]$|[与和]|等人|共同|联合|后来|^(这些|(?:19|20)\d{2}年)/.test(from)) continue
        const object = m[3].split(/的|并在|以及|之后|并且|并于/)[0]
        const to = Array.from(names).filter(n => object.startsWith(n)).sort((a,b)=>b.length-a.length)[0] || object
        if (to.length < 2 || /[与和]|等人|数字|作用|影响|还会|之后/.test(to)) continue
        add({ from, to, relation:m[2].replace(/了$/,''), source:i+1, quote:excerpt, inferred:true })
      }
    }
    // Co-occurrence alone never implies a causal edge.
    const present = Array.from(names).filter(n => n.length > 1 && excerpt.includes(n))
    if (present.length > 1 && !out.some(p=>p.source === i+1)) {
      for (const other of present.slice(1,3)) {
        if (doc?.relations.some(r => [r.from,r.to].includes(present[0]) && [r.from,r.to].includes(other))) continue
        add({from:present[0],to:other,relation:'同篇提及',source:i+1,quote:excerpt,inferred:true})
      }
    }
  })
  return out
}

export function candidateDraft(p:Proposal, e:Evidence, folder:string): Draft {
  const {from, to, relation, inferred} = p
  const title = from + ' · ' + relation + ' · ' + to
  return {
    kind:'explore', title:title.slice(0,500), folder,
    text: [title, inferred ? '关系为待验证的推断' : '关系已人工核对', '引文', p.quote, '来源', e.title, e.url].filter(Boolean).join('\n'),
    entities:[from,to], tags:['研究摘录'],
    relations:[{from,to,relation,evidence:p.quote,url:e.url,inferred}],
    sources:e.url ? [{title:e.title, url:e.url, snippet:p.quote}] : [],
  }
}

function numericalClues(evidence:Evidence[], topic:string) {
  const seen = new Map<string, { value:string; index:number }>()
  const flags = new Set<string>()
  for (const [index,item] of evidence.entries()) {
    const excerpt = item.excerpt
    if (!norm(item.title + excerpt).includes(norm(topic))) continue
    const year = excerpt.match(/(?:19|20)\d{2}年/)?.[0] ?? ''
    for (const match of excerpt.matchAll(/(营收|净利润|交付量|销量|收入|售价|市占率|产量|销售额|价格|成本|增长率|占比|投资额|市场份额)(?:约|达|为|分别为|达到|是|约为|超过|[：:\s]){0,3}([\d,.]+)\s*([%％]|[万亿千]?(?:元|美元|吨|辆|人|台|家|个|部|件))/g)) {
      const [, label, number, unit] = match
      const key = year + label + '（' + norm(unit) + '）'
      const value = number.replace(/,/g,'')
      const prev = seen.get(key)
      if (prev && Number(prev.value) !== Number(value) && prev.index !== index) {
        flags.add(key + '在 [' + (prev.index + 1) + '] 和 [' + (index + 1) + '] 中数值不同，请检查主体、时间与统计口径。')
        evidence[prev.index].challenge = true
        evidence[index].challenge = true
      } else seen.set(key, {value,index})
    }
  }
  return Array.from(flags).slice(0,2)
}

/** Suggestions are questions for follow-up, never additional assertions. */
export function nextDirections(step:Step, docs:Doc[], suggested:string[] = []) {
  const { evidence, topic, proposals } = step
  const gaps = numericalClues(evidence,topic)
  const local = new Set(evidence.flatMap(e => e.docId ? [e.docId] : []))
  const sources = new Set(evidence.map(e => e.url || e.docId))
  const text = evidence.map(e=>e.excerpt).join(' ')
  const lacksTime = !/(?:19|20)\d\d|\d+年/.test(text)
  const lacksCounter = !evidence.some(e=>e.challenge) && !step.findings.some(f=>f.challenge)
  if (!evidence.length) gaps.push('未找到足够相关的资料。请缩短关键词，或先加入资料再重试。')
  else {
    if (!local.size) gaps.push('个人知识库尚无对应资料，当前仅能参考外部摘要。')
    if (sources.size < 2) gaps.push('仅找到一处材料，建议再核对独立来源。')
    if (lacksTime) gaps.push('缺少明确的年代信息，暂时无法判断事件先后。')
    if (lacksCounter) gaps.push('尚未检出明确的反例或局限，这不能证明原观点成立。')
  }
  const leads:Lead[] = []
  function offer(target:string, question:string, reason:string) {
    if (!target.trim() || !question.trim() || question === step.question || leads.some(l=>l.text === question)) return
    leads.push({target:target.slice(0,255),text:question.slice(0,320),reason:reason.slice(0,180)})
  }
  for (const q of suggested.slice(0,2)) offer(topic,q,'模型建议 · 有待查证')
  const counts = new Map<string,number>()
  const related = new Set(proposals.flatMap(p => [p.from,p.to]))
  const nearby = new Set<string>()
  for (const doc of docs) {
    if (local.has(doc.id)) for (const r of doc.relations) {
      if (norm(r.from)===norm(topic)) nearby.add(r.to)
      if (norm(r.to)===norm(topic)) nearby.add(r.from)
    }
    for (const name of new Set([...doc.entities,...doc.relations.flatMap(r=>[r.from,r.to])])) {
      counts.set(name,(counts.get(name)??0)+1)
      if (local.has(doc.id) && text.includes(name)) related.add(name)
    }
  }
  const targets = Array.from(related).filter(n=>n.length >= 2 && norm(n) !== norm(topic))
    .sort((a,b)=>Number(nearby.has(b))-Number(nearby.has(a)) || (counts.get(a)??0)-(counts.get(b)??0))
  for (const name of targets.slice(0,2)) {
    const count = counts.get(name) ?? 0
    offer(name, name.slice(0,80) + '与' + topic.slice(0,80) + '有什么关联？',
      count <= 1 ? '资料薄弱 · 库中仅 ' + count + ' 篇提到该实体' : '相关实体 · 已收录 ' + count + ' 篇')
  }
  if (lacksCounter) offer(topic, topic.slice(0,100) + '有哪些反例、争议和局限？','寻找不同观点')
  if (lacksTime) offer(topic, topic.slice(0,100) + '的发展历程和关键时间点是什么？','补充时间线')
  offer(topic,topic.slice(0,100) + '的影响可以用哪些数据核对？','核对数据与口径')
  offer(topic,topic.slice(0,100) + '涉及哪些参与方及利益关系？','拓展相关实体')
  return { gaps, leads:leads.slice(0,5) }
}

/** Deterministic comparisons never infer causality or assume that two URLs are independent sources. */
export function crossReference(step:Step): { text:string; refs:number[] } | null {
  const rows = step.evidence.map((e,i)=>({...e,n:i+1,body:norm(e.excerpt)}))
    .filter(e=>e.body.includes(norm(step.topic)))
  if (!rows.length) return null
  const years = rows.flatMap(e=>Array.from(e.body.matchAll(/(?:^|[^0-9])((?:19|20)\d\d)\s*年/g),m=>({year:Number(m[1]),n:e.n})))
    .sort((a,b)=>a.year-b.year)
  const early = years[0], late = years.at(-1)
  if (early && late.year>early.year && early.n!==late.n) return {
    text:'提及「'+step.topic+'」的片段，最早提到 '+early.year+' 年，最晚提到 '+late.year+' 年。比较两处材料时应区分时期和统计口径。',
    refs:[early.n,late.n],
  }
  const counter = rows.find(e=>e.challenge)
  const other = rows.find(e=>!e.challenge)
  if (counter && other) return {
    text:'关于「'+step.topic+'」，同时找到了常规描述和可能的限制条件。请对照适用范围，再判断两者有无冲突。',
    refs:[other.n,counter.n],
  }
  const same = step.leads.find(l=>l.target!==step.topic && rows.some(r=>r.body.includes(norm(l.target))))
  if (same) return {
    text:'「'+same.target+'」与「'+step.topic+'」出现在同一片段，可沿这个方向继续核对关系和影响。',
    refs:rows.filter(e=>e.body.includes(norm(same.target))).map(e=>e.n).slice(0,3),
  }
  return null
}
