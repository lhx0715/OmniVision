import type { Doc } from './types'
import { studyUrl, type Evidence } from './researchSchema'

const groups = [
  ['马斯克', 'elon musk'], ['乔布斯', 'steve jobs'], ['比特币', 'bitcoin', 'btc'],
  ['英伟达', 'nvidia'], ['特斯拉', 'tesla'], ['苹果公司', 'apple inc'],
  ['电动汽车', '电动车', '纯电汽车', '新能源汽车'], ['人工智能', 'ai', 'artificial intelligence'],
  ['机器学习', 'machine learning'], ['大模型', '语言模型', 'llm'], ['芯片', '半导体', '集成电路'],
  ['营收', '收入', '销售额'], ['价格', '定价', '售价'], ['出货量', '交付量', '销量'],
  ['起因', '缘由', '原因', '导致', '引发'], ['影响', '作用', '后果', '推动'],
  ['反例', '争议', '质疑', '限制', '局限', '风险', '缺点', '反对', '不足'],
  ['竞争', '对手', '竞品'], ['创办', '创立', '创始人', '成立'], ['时间线', '历史', '历程'],
  ['融资', '投资', '出资'], ['监管', '法规', '政策'], ['增长', '提升', '增加'],
  ['碳排放', '温室气体', '二氧化碳'], ['储能', '蓄电'], ['光伏', '太阳能发电'],
]
const ignore = new Set('怎么 为什么 怎么样 如何 什么 有哪些 哪些 如何理解 之间 是否 是谁 哪年 多少 哪个 为什么 资料 知识库 根据 现有 这个 它们 据此 哪些 请问 帮我 查询 分析 还有 研究 关于 以及 关系 信息 提及 相关 请给 证据 可以 总结 观点 其他 问题 什么样 哪里 看法 我们 请帮我 the and how what who are can about for why is on in from of'.split(' '))
type Segmenter = { segment: (input:string) => Iterable<{segment:string; isWordLike:boolean}> }
const Segment = (Intl as unknown as {Segmenter?: new (s:string, o: {granularity:string}) => Segmenter}).Segmenter
const segmenter = Segment && new Segment('zh', {granularity:'word'})
const han = /[\p{Script=Han}]+/gu
const english = /[\p{Letter}\p{Number}]+/gu
export const norm = (s:string) => s.normalize('NFKC').toLowerCase().trim()
const critical = /质疑|反驳|例外|反例|[但却]|争议|相反|未能|不能|未必|并非|不一定|不足|不成立|不代表|不符合|不支持|没有|否认|下滑|下降|减少|风险|局限|限制|失败|无法|相悖|负面|批评|反对|(?:\bno evidence|however|contrary|declined|controvers|disputed|limitations?\b)/i
export const isCritical = (s:string) => critical.test(s)

// Match Latin words at token boundaries. “AI” in “paid” and “Mac” in “machine” are unrelated.
function includesWord(text:string, word:string) {
  if (!word) return false
  if (!/^[a-z0-9]/.test(word)) return text.includes(word)
  let offset = text.indexOf(word)
  while (offset !== -1) {
    if (!/[a-z0-9]/.test(text.charAt(offset-1)) && !/[a-z0-9]/.test(text.charAt(offset+word.length))) return true
    offset = text.indexOf(word,offset+1)
  }
  return false
}

function countWords(text: string) {
  const words = new Map<string, number>()
  function push(s: string) {
    if (s.length >= 2 && !ignore.has(s)) words.set(s, (words.get(s) ?? 0) + 1)
  }
  if (segmenter) {
    for (const w of segmenter.segment(text)) if (w.isWordLike) push(w.segment)
  }
  for (const s of text.match(english) ?? []) if (s.length <= 18) push(s)
  // Bigrams retain proper nouns, mixed-language product names and terms outside the segmenter's dictionary.
  for (const s of text.match(han) ?? []) for (let i = 1; i < s.length; i++) push(s.slice(i-1, i+1))
  return words
}

function queryTerms(query: string, topic: string) {
  const words = new Map<string, number>()
  const clean = norm(query).replace(/是什么|有什么|有哪些|怎么办|怎么样|有何|请问|为什么|的关系|之间|分别|如何|什么|哪些|是否|有没有|告诉我|相关的|帮我|根据|关于|多少|怎样|怎么|为何|请你|一下|分析|给出|证据|有什么|资料|[的了与及是吗呢和对在]/g, ' ')
  for (const word of countWords(clean).keys()) words.set(word, word.length > 2 ? 1.6 : 1)
  if (topic && topic.length < 64) words.set(norm(topic), 2.4)
  if (!words.size && !topic && clean.trim().length === 1) words.set(clean.trim(), 1)
  for (const group of groups) {
    if (group.some(w => words.has(w) || (w.length > 2 && clean.includes(w)))) {
      for (const word of group) if (!words.has(word)) words.set(word, 0.55)
    }
  }
  return Array.from(words).slice(0, 96)
}

export function inferTopic(question:string, docs: Doc[], previous = '') {
  const q = norm(question)
  let explicit = ''
  function inspect(name:string) {
    if (name.length >= 2 && name.length <= 80 && name.length > explicit.length && includesWord(q,norm(name))) explicit = name
  }
  for (const doc of docs) {
    inspect(doc.title)
    doc.entities.forEach(inspect)
    for (const r of doc.relations) { inspect(r.from); inspect(r.to) }
  }
  if (explicit) return explicit
  if (previous && (/^(它|他|她|这个|那么|还|那|上述|其中|有何|为什么|为何|有没|如何|还有|该|是否|具体|对此|再|哪)/.test(q) || q.length <= 3 && /[呢吗？?]$/.test(q))) return previous
  const clean = question.replace(/^(关于|请问|请分析|请介绍|告诉我|为什么|如何评价|谁是|什么是|分析一下|比较)/,'')
    .split(/的|是什|有什|有哪|怎么样|有何|如何|是否|为什么|和谁|为何|怎么|对于|哪些|到底|成立于|什么时候|哪一|[？?！!，。；;、]|\s+vs\s+/i)[0].trim()
  return (clean || previous || question).slice(0, 100)
}

type Raw = { doc: Doc; text: string; body: number; heading: number; critical: boolean }
export type Ranked = { evidence: Evidence; score: number; relevant: boolean }
const turn = () => new Promise(resolve => setTimeout(resolve, 0))

/** First limit the candidate set per document, then use BM25 for length- and rarity-aware ranking. */
export async function retrieve(question:string, topic:string, docs:Doc[], challenge:boolean, semantic:boolean, signal:AbortSignal) {
  signal.throwIfAborted()
  const terms = queryTerms(question, topic)
  const priority = (p:Raw) => p.body + Math.min(4,p.heading / 2) + (challenge && p.critical ? 3 : 0)
  const trimPool = () => {
    pool.sort((a,b) => priority(b) - priority(a))
    if (pool.length > 600) pool.length = 600
  }
  const weight = (text:string) => {
    const lower = norm(text)
    let value = 0
    for (const [term, boost] of terms) if (includesWord(lower,term)) value += boost
    return value
  }
  const anchor = norm(topic)
  const aliases = groups.find(group => group.includes(anchor)) || [anchor]
  const anchored = (text:string) => {
    const lower = norm(text)
    return aliases.some(name=>includesWord(lower,name))
  }
  const required = !!topic && topic.length >= 2 && (question.includes(topic+'的') ||
    docs.some(d=>d.entities.some(name=>norm(name)===anchor)))
  const perDocument = semantic ? 12 : 8
  const pool: Raw[] = []
  let chunks = 0
  let bytes = 0
  for (const doc of docs) {
    bytes += doc.text.length
    if (bytes > 512_000) {
      bytes = 0
      await turn()
      signal.throwIfAborted()
    }
    if (required && !anchored(doc.title + ' ' + doc.entities.join(' ')) && !anchored(doc.text)) continue
    const heading = weight(doc.title + ' ' + doc.tags.join(' ') + ' ' + doc.entities.join(' '))
    const kept: Raw[] = []
    const rank = (p:Raw) => p.body + (challenge && p.critical ? 2.5 : 0)
    // Overlap long sentences so keywords crossing a chunk boundary remain searchable.
    const chunker = /[^。！？；\n]{1,360}[。！？；]?/gu
    let m:RegExpExecArray|null
    while ((m=chunker.exec(doc.text))) {
      if (m[0].length>=360 && !/[。！？；]$/.test(m[0]) && chunker.lastIndex < doc.text.length) chunker.lastIndex -= 64
      if (++chunks % 600 === 0) { await turn(); signal.throwIfAborted() }
      const text = m[0].trim().slice(0, 600)
      if (text.length < 2 || /^https?:\/\/\S+$/i.test(text)) continue
      if (doc.kind === 'explore' && doc.tags.includes('研究摘录') &&
          !doc.relations.some(r=>r.evidence?.includes(text))) continue
      const body = weight(text)
      if (!body && !heading) continue
      const entry = {doc,text,body,heading,critical:isCritical(text)}
      if (kept.length >= perDocument && rank(kept[perDocument-1]) >= rank(entry)) continue
      kept.push(entry)
      kept.sort((a,b) => rank(b) - rank(a))
      if (kept.length > perDocument) kept.pop()
    }
    pool.push(...kept)
    if (pool.length>1200) trimPool()
  }
  trimPool()
  signal.throwIfAborted()
  const top = pool
  if (!top.length) return []
  const frequency = new Map<string,number>()
  const index = top.map(raw => {
    const text = norm(raw.text)
    const tf = countWords(text)
    for (const [word] of terms) {
      if (!tf.has(word) && includesWord(text,word)) tf.set(word, 1)
      if (tf.has(word)) frequency.set(word, (frequency.get(word) ?? 0) + 1)
    }
    return { raw, tf, length: Math.max(1, tf.size) }
  })
  const average = index.reduce((n,x) => n+x.length,0) / index.length
  return index.map(({raw, tf, length}): Ranked => {
    let bm = 0
    for (const [word, boost] of terms) {
      const count = tf.get(word) ?? 0
      if (!count) continue
      const n = frequency.get(word)
      const idf = Math.log(1 + (index.length - n + 0.5) / (n + 0.5))
      bm += boost * idf * (count * 2.2) / (count + 1.2 * (0.25 + 0.75 * length / average))
    }
    const {doc, text} = raw
    const source = doc.sources.find(s => s.snippet?.includes(text)) ??
      (doc.kind === 'web' && doc.sources.length === 1 ? doc.sources[0] : undefined)
    const evidence:Evidence = {
      kind: 'local', title: doc.title, excerpt:text, docId:doc.id,
      url: source && studyUrl(source.url) ? source.url : undefined, challenge: raw.critical,
      provenance: doc.tags.includes('示例') ? '示例摘记'
        : doc.kind === 'report' || doc.kind === 'card' ? '报告摘录'
        : doc.kind === 'explore' ? doc.relations.some(r=>r.inferred) ? '研究推断' : '研究摘录' : undefined,
    }
    const score = bm + raw.body * 0.45 + Math.min(raw.heading, 8) * 0.22 +
      (includesWord(norm(text),anchor) ? 1.4 : 0) + (challenge && raw.critical ? 5 : 0)
    return { evidence, score, relevant: raw.body > 0 || raw.heading > 0 }
  }).sort((a,b) => b.score - a.score)
}

export function diversify(ranked: Ranked[], limit: number) {
  const chosen: Ranked[] = []
  const seen = new Set<string>()
  const count = new Map<string, number>()
  for (const perDoc of [1, 3, limit]) for (const hit of ranked) {
    if (chosen.length >= limit) return chosen
    const key = norm(hit.evidence.excerpt)
    const id = hit.evidence.docId ?? hit.evidence.url
    if (!hit.relevant || seen.has(key) || (count.get(id) ?? 0) >= perDoc) continue
    // Avoid repeating a weak partial match when its stronger overlapping passage is already included.
    if (key.length >= 64 && chosen.some(other=>{
      if (other.evidence.docId !== id || other.score < 2 * hit.score) return false
      const text = norm(other.evidence.excerpt)
      return text.startsWith(key.slice(-64)) || text.endsWith(key.slice(0,64))
    })) continue
    seen.add(key)
    chosen.push(hit)
    count.set(id, (count.get(id) ?? 0) + 1)
  }
  return chosen
}

export function blendSemantic(candidates: Ranked[], scores:number[]) {
  if (scores.length !== candidates.length || !scores.every(Number.isFinite)) throw Error('bad scores')
  const max = Math.max(1,...candidates.map(c=>c.score))
  return candidates.map((hit,i) => ({
    ...hit, score: hit.score / max + scores[i] * 1.5, relevant: hit.relevant || scores[i] >= 0.56,
  })).sort((a,b) => b.score - a.score)
}
