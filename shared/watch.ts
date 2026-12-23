import { z } from 'zod'

export const safeUrl = z.string().max(4096).refine(value => {
  try {
    const link = new URL(value)
    return ['http:', 'https:'].includes(link.protocol) && !link.username && !link.password
  } catch { return false }
})
export const sourceSchema = z.object({
  title: z.string().trim().min(1).max(500), url: safeUrl, snippet: z.string().max(5000).optional(),
})
export const stamp = z.number().int().nonnegative().max(8.64e15)
export const cadence = z.union([z.literal(6), z.literal(24), z.literal(168)])
export const subscribeSchema = z.object({topic: z.string().trim().min(1).max(160), hours: cadence})
const previousSchema = sourceSchema.omit({url:true}).extend({foundAt:stamp})
export const watchSchema = subscribeSchema.extend({
  id: z.string().min(1).max(128),
  createdAt: stamp, lastChecked: stamp, lastRead: stamp, nextCheck: stamp, paused: z.boolean(),
  error: z.string().max(500),
  entries: z.array(sourceSchema.extend({foundAt:stamp, changed:z.boolean(),previous:previousSchema.optional()})).max(80),
})
export type Watch = Omit<Required<z.infer<typeof watchSchema>>,'entries'> & {
  entries: {title:string;url:string;snippet?:string;foundAt:number;changed:boolean;previous?:{title:string;snippet?:string;foundAt:number}}[]
}
export const HOUR = 3600000
export function newWatch(id:string, topic:string, hours: Watch['hours'], now=Date.now()):Watch {
  return { id, topic:topic.trim(), hours, createdAt:now, lastChecked:0, lastRead:0, nextCheck:0, paused:false, error:'', entries:[] }
}
export function recordCheck(watch: Watch, results: unknown, now = Date.now()):Watch {
  const items = z.array(sourceSchema).max(24).parse(results)
  const previous = new Map(watch.entries.map(entry => [entry.url,entry]))
  const entries = new Map<string, Watch['entries'][number]>()
  for (const item of items) {
    if (entries.has(item.url)) continue
    const old = previous.get(item.url)
    if (old && old.snippet === item.snippet && old.title === item.title) continue
    entries.set(item.url, {title:item.title,url:item.url,snippet:item.snippet, foundAt: now, changed: !!old,
      ...(old && {previous:{title:old.title,snippet:old.snippet,foundAt:old.foundAt}}) })
    previous.delete(item.url)
  }
  const merged = [...entries.values(), ...previous.values()].slice(0,80)
  return {...watch, entries: merged, lastChecked:now, nextCheck:now+watch.hours*HOUR, error:''}
}
