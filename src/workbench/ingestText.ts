/// <reference lib="es2022.intl" />
import type { Doc, Draft, LinkFact } from './types'

export function subtitleText(raw: string): string {
  const lines: string[] = []
  // 分组读取避免把时间戳、序号和样式块当作正文，保留字幕内单独出现的数字。
  for (const block of raw.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    if (/^\s*(NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue
    const rows = block.split('\n')
    const time = rows.findIndex(line => /\d{2}:\d{2}[,.]\d+\s*-->/.test(line))
    if (time < 0) continue
    const stamp = rows[time].split(/[,.]/, 1)[0].trim()
    for (const row of rows.slice(time + 1)) {
      const text = row.replace(/<[^<>]*>/g, '').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').trim()
      if (text && !lines.at(-1)?.endsWith('] ' + text)) lines.push(`[${stamp}] ${text}`)
    }
  }
  return lines.join('\n')
}

const stop = new Set(('如果 可以 所以 这里 这个 那个 人们 我们 他们 你们 以及 以后 由于 曾经 一种 一个 需要 其中 这些 通过 自己 对于 可能 相关 文章 部分 同时 之间 进行 包括 分析 数据 资料 研究 信息 来源 主要 现在 出现 已经 开始 方法 使用' +
  ' the for how are that have this was with all from what and you into can more not about they also which get https http www com png jpg github readme').split(' '))

function keywords(text: string, title: string) {
  const sample = title + '\n' + text.slice(0, 24000).replace(/https?:\/\/\S+/g,' ')
  const segmenter = typeof Intl.Segmenter === 'function' && new Intl.Segmenter('zh', { granularity: 'word' })
  const terms = segmenter
    ? Array.from(segmenter.segment(sample), ({segment}) => segment)
    : sample.match(/[\p{Script=Han}]{2,4}|[a-zA-Z][\w.-]+/gu) ?? []
  const counts = new Map<string, number>()
  for (const word of terms) {
    if (!/^[\p{L}][\p{L}\d.+-]{1,29}$/u.test(word) || stop.has(word.toLowerCase())) continue
    if (/^[a-z]{1,2}$/i.test(word) && !/^[A-Z]{2}$/.test(word)) continue
    counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  const score = (word: string) => counts.get(word)! + (title.includes(word) ? 4 : 0) + (word.length > 2 ? 1 : 0)
  return [...counts.keys()].sort((a,b) => score(b) - score(a)).slice(0, 12)
}

const topics: [string, RegExp][] = [
  ['人工智能', /人工智能|大模型|机器学习|深度学习|\bLLM\b|OpenAI|ChatGPT|神经网络/i],
  ['技术与工程', /编程|软件|算法|开源|技术|计算机|芯片|半导体|电池|汽车|工程|javascript|python|GitHub/i],
  ['商业与经济', /公司|创立|市场|企业|行业|股票|货币|金融|财报|经济|投资|商业/i],
  ['自然科学', /物理|化学|生物|天文|数学|科学|气候|地质|海洋/],
  ['人文与历史', /文学|小说|艺术|朝代|历史|诗人|文化|古代|哲学|诗词/],
  ['体育与赛事', /世界杯|运动会|比赛|冠军|足球|奥运|球队/],
]

export function recommendFolder(text: string, terms: string[], docs: Doc[]) {
  const folders = new Map<string, number>()
  for (const doc of docs) {
    if (!doc.folder) continue
    const hits = terms.filter(t => doc.entities.includes(t) || doc.tags.includes(t))
    if (hits.length) folders.set(doc.folder, (folders.get(doc.folder) ?? 0) + hits.length)
  }
  const top = [...folders.entries()].sort((a,b) => b[1] - a[1])[0]
  if (top && top[1] > 1) return top[0]
  return topics.find(([, match]) => match.test(text))?.[0] ?? ''
}

function localRelations(sentences: string[]): LinkFact[] {
  const found = new Map<string, LinkFact>()
  const verb = /(共同创立|联合创办|参与创建|创立|创办|建立|成立|发明|推出|发布|研发|开发|投资|收购|加入|担任|属于|位于|导致|引发|推动|促成|影响|创作|提出|设计|制造|生产|运营|孵化|创始人是)/
  for (const raw of sentences) {
    const evidence = raw.trim().replace(/^\s*[-*#]\s*/, '')
    if (evidence.length > 180 || /[?？]|据说|可能|并非|没有|是否|不是|尚未|未能|并未|如果|假如|不会|不能|无法|否认/.test(evidence)) continue
    const match = verb.exec(evidence)
    if (!match || /[不未没无非]$/.test(evidence.slice(0, match.index))) continue
    const date = evidence.match(/(?:1\d{3}|20\d{2})(?:年\d{1,2}月(?:\d{1,2}日)?)?/)?.[0]
    const from = evidence.slice(0, match.index).replace(/\s*(?:于|在)?\s*\d{4}年?(?:\d{1,2}月)?(?:\d{1,2}日)?\s*/g, '')
      .split(/[，,：:、。]/).at(-1).trim().replace(/(?:曾经|曾|共同|联合|正式|成功|还|又|一直|在|于)$/, '')
    const to = evidence.slice(match.index + match[0].length).replace(/^(?:了|过)?\s*/, '')
      .split(/[，,。；;！!]|并且|并于|以及|的同时|（|\(/)[0].trim()
    if (![from, to].every(item => item && item.length <= 26 && evidence.includes(item) && !stop.has(item))) continue
    if (from === to || /^(这|他|她|其|它|该|我|你|一[种款项家个])/.test(from) || /(持续|因此|从而)$/.test(from)) continue
    const relation = match[0]
    found.set([from, relation, to].join('|'), { from, to, relation, evidence, date, inferred: true })
    if (found.size >= 8) break
  }
  return [...found.values()]
}

export function analyze(title: string, text: string, docs: Doc[]): Required<Pick<Draft, 'summary' | 'tags' | 'entities' | 'relations' | 'folder'>> {
  const sample = text.slice(0, 24000)
  const sentences = sample.split(/(?<=[。！？；!])|[\r\n]+|(?<=\.)\s+/).map(item => item.trim()).filter(Boolean)
  const terms = keywords(sample, title)
  const relations = localRelations(sentences)
  const entities = new Set(relations.flatMap(r => [r.from, r.to]))
  for (const name of sample.matchAll(/《([^《》\n]{1,30})》|(?:\b[A-Z][\w+-]*(?: [A-Z][\w+-]*){0,2})\b/g)) {
    const value = name[1] || name[0]
    if (value.length > 1 && !stop.has(value.toLowerCase())) entities.add(value)
    if (entities.size >= 12) break
  }
  for (const doc of docs.slice(0, 300)) {
    for (const word of doc.entities) {
      if (word.length >= 2 && sample.includes(word)) entities.add(word)
      if (entities.size >= 14) break
    }
    if (entities.size >= 14) break
  }
  const tags = terms.slice(0, 6)
  const linked = [...entities]
  if (!linked.length) linked.push(...terms.slice(0, 3))
  const folder = recommendFolder(title + '\n' + sample, [...new Set([...linked, ...tags])], docs)
  const clean = sentences.filter(s => s.length >= 8 && !/^(?:https?:|!\[|#|<|〔第)/.test(s)).slice(0, 240)
  const summary = clean.map((line,index) => ({
    line, index, score: tags.filter(word => line.includes(word)).length + (index === 0 ? 2 : 0),
  })).sort((a,b) => b.score - a.score).slice(0, 3).sort((a,b) => a.index - b.index)
    .map(s => s.line).join(' ') || sample
  return { summary: summary.length > 210 ? summary.slice(0, 209) + '…' : summary, tags, entities: linked, relations, folder }
}

export function termsFromInput(input: string) {
  return [...new Set(input.split(/[，,、;；\n]/).map(t => t.trim()).filter(Boolean))]
}

export function draftTitle(input: string, text: string) {
  return input.trim().slice(0, 500) || text.trim().split(/\n/)[0].replace(/^#+\s*/, '').trim().slice(0, 60) || '未命名笔记'
}
