import type { EntityType } from '@shared/types.js'
import type { SourceAdapter, SourceName, Dimension, SearchOpts, RecallResult, RawDoc } from './types.js'
import { tavilyAdapter } from './tavilyAdapter.js'
import { exaAdapter } from './exaAdapter.js'
import { githubAdapter } from './githubAdapter.js'
import { searxngAdapter } from './searxngAdapter.js'
import { serperAdapter } from './serperAdapter.js'
import { duckduckgoAdapter } from './duckduckgoAdapter.js'
import { openverseAdapter } from './openverseAdapter.js'
import { wikipediaAdapter } from './wikipediaAdapter.js'
import { dedupe } from '../fusion/dedupe.js'
import { rrfFuse } from '../fusion/rrf.js'
import { makeCacheKey, getCached, setCache, cleanExpired } from '../searchCache.js'
import { isAvailable } from '../quotaGuard.js'
import { filterSources } from '../riskGuard.js'

const adapters = [
  searxngAdapter, serperAdapter, tavilyAdapter, exaAdapter,
  wikipediaAdapter, duckduckgoAdapter, githubAdapter, openverseAdapter,
]
const requiredEnv: Partial<Record<SourceName, string>> = {
  searxng: 'SEARXNG_URL', serper: 'SERPER_API_KEY', tavily: 'TAVILY_API_KEY', exa: 'EXA_API_KEY',
}
const entityOnly = new Set<SourceName>(['wikipedia', 'duckduckgo', 'openverse'])

export function getActiveAdapters(entityType: EntityType, dimension?: Dimension): SourceAdapter[] {
  return adapters.filter(adapter => {
    const env = requiredEnv[adapter.name]
    if (env && !process.env[env]?.trim()) return false
    if (dimension) return adapter.supports(entityType, dimension)
    return adapter.name !== 'github' || entityType === 'ITEM'
  })
}

/** 统一在各源的缓存读取与检索后过滤，避免只有部分适配器遵守来源范围。 */
export function matchesSourcePolicy(url: string, opts: Pick<SearchOpts, 'includeDomains' | 'excludeDomains'>) {
  if (typeof url !== 'string' || url.length > 4096 || !/^https?:\/\//i.test(url) || !URL.canParse(url)) return false
  const parsed = new URL(url)
  if (parsed.username || parsed.password) return false
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  const matches = (entry: string) => {
    const [domain, ...path] = entry.toLowerCase().split('/')
    const prefix = '/' + path.join('/')
    return (host === domain || host.endsWith('.' + domain))
      && (!path.length || parsed.pathname === prefix || parsed.pathname.startsWith(prefix + '/'))
  }
  return (!opts.includeDomains?.length || opts.includeDomains.some(matches)) && !opts.excludeDomains?.some(matches)
}

export async function searchAll(
  query: string,
  opts: SearchOpts,
  active: SourceAdapter[],
): Promise<RecallResult> {
  opts.signal?.throwIfAborted()
  if (active.length) await cleanExpired()
  const settled = await Promise.allSettled(active.map(async adapter => {
    const name = adapter.name
    const term = entityOnly.has(name) && opts.subject ? opts.subject : query
    const key = makeCacheKey(term, name, opts)
    const cached = opts.refresh ? null : await getCached(key)
    opts.signal?.throwIfAborted()
    if (!cached && !isAvailable(name)) return { docs: [], images: [] }

    const result = cached ?? await adapter.search(term, opts)
    opts.signal?.throwIfAborted()
    const docs = result.docs.filter(doc => doc && typeof doc.title === 'string' && doc.title.trim()
      && typeof doc.content === 'string' && doc.content.trim() && matchesSourcePolicy(doc.url, opts))
    // 不让被拒绝的材料进入模型上下文、统计或缓存。摘要可能包含已排除页面，只使用可核对原文。
    const filtered = {
      docs: filterSources(docs).slice(0, opts.maxResults ?? 8).map(doc => ({
        ...doc,
        source: name,
        title: doc.title.trim().slice(0, 500),
        content: doc.content.trim().slice(0, 2000),
        publishedAt: typeof doc.publishedAt === 'string' ? doc.publishedAt.slice(0, 64) : undefined,
      })),
      images: (result.images ?? []).filter(url => matchesSourcePolicy(url, opts)).slice(0, 12),
    }
    if (!cached) await setCache(key, term, name, opts.dimension, filtered)
    return filtered
  }))

  opts.signal?.throwIfAborted()
  const perSource: { source: SourceName; docs: RawDoc[] }[] = []
  const bySource: Record<string, number> = {}
  const images = new Set<string>()
  settled.forEach((result, i) => {
    const source = active[i].name
    if (result.status === 'rejected') {
      console.warn(`[sources] ${source} 暂时不可用`)
      return
    }
    const { docs } = result.value
    perSource.push({ source, docs })
    bySource[source] = docs.length
    for (const image of result.value.images) images.add(image)
  })

  const { docs } = dedupe(rrfFuse(perSource))
  return { docs, bySource, images: [...images], perSource }
}
