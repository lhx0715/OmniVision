import Dexie, { type Table } from 'dexie'
import { z } from 'zod'
import { safeUrl, sourceSchema, stamp, watchSchema, type Watch } from '@shared/watch'
import type { Doc, Draft } from './types'

export interface Session { id: string; updatedAt: number; data: unknown }
type Row = Doc & { signature: string }
class Notebook extends Dexie {
  docs!: Table<Row, string>
  sessions!: Table<Session, string>
  watches!: Table<Watch, string>
  constructor() {
    super('omnivision-personal')
    this.version(1).stores({
      docs: 'id, originId, signature, folder, updatedAt',
      sessions: 'id, updatedAt',
      watches: 'id, &topic, nextCheck',
    })
  }
}
export const db = new Notebook()

const name = z.string().trim().min(1).max(255)
const list = (len:number, count:number) => z.array(z.string().trim().min(1).max(len)).max(count)
  .transform(values => [...new Set(values)]).default([])
const schema = z.object({
  id:z.string().min(1).max(128), kind:z.enum(['note','web','file','report','explore','card']),
  title:z.string().trim().min(1).max(500), text:z.string().trim().min(1).max(2_000_000),
  summary:z.string().max(5000).default(''), folder:z.string().trim().max(100).default(''),
  entities:list(255,500), tags:list(100,100), sources:z.array(sourceSchema).max(500).default([]),
  relations:z.array(z.object({
    from:name, to:name, relation:z.string().trim().min(1).max(100),
    evidence:z.string().max(5000).optional(), url:z.union([safeUrl,z.literal('')]).optional(),
    date:z.string().max(100).optional(), inferred:z.boolean().optional(),
  })).max(1000).default([]),
  originId:z.string().max(4096).default(''), createdAt:stamp, updatedAt:stamp, reviewedAt:stamp.optional(), pinned:z.boolean().default(false),
})

// This index limits comparisons without indexing private document bodies. Always verify the full text.
function row(input:unknown):Row {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new Error('资料字段无效或超长（' + parsed.error.issues[0].path.join('.') + '），请检查内容和链接。')
  const doc = parsed.data as Doc
  const text = doc.text
  const signature = [text.length,text.slice(0,36),text.slice(-36)].join(':')
  return { ...doc, signature }
}
export function uid() {
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,'0')).join('')
}
async function insert(next:Row) {
  const existing = await db.docs.get(next.id)
    ?? (next.originId ? await db.docs.where('originId').equals(next.originId).first() : undefined)
    ?? await db.docs.where('signature').equals(next.signature).and(doc=>doc.text === next.text).first()
  if (existing) return {doc:existing, inserted:false}
  await db.docs.add(next)
  return {doc:next,inserted:true}
}
export async function collect(draft:Draft) {
  const now = Date.now()
  const next = row({...draft, id:uid(),createdAt:now,updatedAt:now})
  return db.transaction('rw',db.docs,()=>insert(next))
}
export async function add(draft:Draft) { return (await collect(draft)).doc }
export function bulkEdit(changes:{ id:string;changes:Partial<Draft> & { pinned?:boolean } }[]) {
  return db.transaction('rw',db.docs, async () => {
    for (const { id,changes:patch } of changes) {
      const doc = await db.docs.get(id)
      if (!doc) throw new Error('资料已被移除，请刷新后重试。')
      await db.docs.put(row({...doc,...patch,id,createdAt:doc.createdAt,updatedAt:Date.now()}))
    }
  })
}
export function edit(id:string,changes:Partial<Draft> & {pinned?:boolean}) { return bulkEdit([{id,changes}]) }
export async function markReviewed(id:string) {
  if (!await db.docs.update(id,{reviewedAt:Date.now()})) throw new Error('资料已被移除。')
}
export function remove(id:string) { return db.docs.delete(id) }

export function dump() {
  return db.transaction('r',db.docs,db.sessions,db.watches,async () => JSON.stringify({
    format:'omnivision-personal', version:1, date:new Date().toISOString(),
    docs:(await db.docs.toArray()).map(doc => schema.parse(doc)),
    sessions:await db.sessions.toArray(),watches:await db.watches.toArray(),
  }))
}

const backupSchema = z.object({
  format:z.literal('omnivision-personal'), version:z.literal(1),
  docs:z.array(schema).max(50000), watches:z.array(watchSchema).max(5000),
  sessions:z.array(z.object({id:z.string().min(1).max(128),updatedAt:stamp,data:z.unknown()})).max(10000),
})
export function parseBackup(text:string, isStudy:(data:unknown)=>boolean) {
  const file = backupSchema.safeParse(JSON.parse(text))
  if (!file.success || !file.data.sessions.every(s=>isStudy(s.data) && (s.data as {id:string})?.id===s.id)) throw new Error('备份版本、研究记录或资料格式不正确。')
  return {docs:file.data.docs.map(row),sessions:file.data.sessions as Session[],watches:file.data.watches as Watch[]}
}
// Merge only, never overwrite. Imported watches require manual activation before any network traffic.
export function restore(file:ReturnType<typeof parseBackup>) {
  return db.transaction('rw',db.docs,db.sessions,db.watches,async () => {
    let count = 0
    for (const doc of file.docs) if ((await insert(doc)).inserted) count++
    for (const session of file.sessions) {
      if (await db.sessions.get(session.id)) continue
      await db.sessions.add(session)
      count++
    }
    for (const watch of file.watches) {
      if (await db.watches.get(watch.id) || await db.watches.where('topic').equals(watch.topic).count()) continue
      await db.watches.add({...watch,paused:true})
      count++
    }
    return count
  })
}
export function download(name:string, text:string, mime='text/markdown') {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text],{type:mime+';charset=utf-8'}))
  link.download = name.replace(/[\\/:*?"<>|]/g, '_')
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),3000)
}
