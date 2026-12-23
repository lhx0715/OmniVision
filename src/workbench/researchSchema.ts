import { uid } from './db'
import { z } from 'zod'
import { isWebLink } from '../lib/utils'

export const modeNames = { free: '自由探索', guided: '智能拓展', deep: '深度研究', challenge: '反向验证' } as const
export type StudyMode = keyof typeof modeNames
export interface Evidence {
  kind: 'local' | 'external'
  title: string
  excerpt: string
  url?: string
  docId?: string
  challenge: boolean
  provenance?: '示例摘记' | '报告摘录' | '研究推断' | '研究摘录'
}
export interface Finding { analysis: string; source: number; quote: string; challenge: boolean }
export interface Proposal {
  from: string; to: string; relation: string; source: number; quote: string
  inferred: boolean
}
export interface Lead { text: string; reason: string; target: string }
export interface Step {
  id: string
  parent: string | null
  at: number
  mode: StudyMode
  question: string
  topic: string
  evidence: Evidence[]
  findings: Finding[]
  proposals: Proposal[]
  leads: Lead[]
  gaps: string[]
  warnings: string[]
  methods: string[]
}
export interface Study { v: 1; id: string; title: string; updatedAt: number; steps: Step[]; head: string }

const str = (n: number) => z.string().min(1).max(n)
const id = str(255)
const time = z.number().int().min(0).max(8640000000000000)
// URL() also accepts incomplete scheme-relative strings such as "https:example.org".
// In a same-scheme page an anchor may resolve those against the current document.
export function studyUrl(value:string): boolean {
  return /^https?:\/\/[^/\\\s]/i.test(value) && !/[\\\s\p{Cc}\p{Cf}]/u.test(value) && isWebLink(value)
}
const link = str(4096).refine(studyUrl)
const evidence = z.object({
  kind: z.enum(['local','external']), title: str(500), excerpt: str(650), url: link.optional(),
  docId: id.optional(), challenge: z.boolean(),
  provenance:z.enum(['示例摘记','报告摘录','研究推断','研究摘录']).optional(),
}).strict().refine(e => e.kind === 'local' ? !!e.docId : !!e.url && !e.docId)
const ref = { source: z.number().int().positive(), quote: str(650) }
const step = z.object({
  id, parent: id.nullable(), at: time, mode: z.enum(['free', 'guided', 'deep', 'challenge']),
  question: str(320), topic: str(255), evidence: z.array(evidence).max(10),
  findings: z.array(z.object({ ...ref, analysis: str(260), challenge: z.boolean() }).strict()).max(5),
  proposals: z.array(z.object({
    ...ref, from: str(255), to: str(255), relation: str(100), inferred: z.boolean(),
  }).strict()).max(10),
  leads: z.array(z.object({ text: str(320), target: str(255), reason: str(180) }).strict()).max(6),
  gaps: z.array(str(500)).max(10), warnings: z.array(str(320)).max(8), methods: z.array(str(80)).max(8),
}).strict().refine(s => [...s.findings, ...s.proposals].every(
  f => s.evidence[f.source - 1]?.excerpt.includes(f.quote),
))
const schema = z.object({
  v: z.literal(1), id, title: str(320), updatedAt: time, head: id, steps: z.array(step).min(1).max(100),
}).strict()

/** Imported sessions must be a connected tree, index their own evidence and contain only safe source links. */
export function isStudy(value: unknown): value is Study {
  const result = schema.safeParse(value)
  if (!result.success) return false
  const known = new Set<string>()
  for (const s of result.data.steps) {
    if (known.has(s.id) || (known.size ? !known.has(s.parent) : s.parent !== null)) return false
    known.add(s.id)
  }
  return known.has(result.data.head)
}

export function ancestry(study: Study, id = study.head): Step[] {
  const nodes = new Map(study.steps.map(s => [s.id, s]))
  const path: Step[] = []
  for (let s = nodes.get(id); s && path.length < nodes.size; s = nodes.get(s.parent)) path.unshift(s)
  return path
}

export function appendStep(study: Study | null, step: Step): Study {
  const next = {
    v: 1 as const, id: study?.id ?? uid(), title: study?.title ?? step.question,
    updatedAt: step.at, head: step.id, steps: [...(study?.steps ?? []), step],
  }
  if (!isStudy(next)) throw Error('此研究无法继续保存，请新建研究。')
  return next
}
