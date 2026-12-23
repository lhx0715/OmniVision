import { localDictCheck } from '../../../shared/riskDict.js'
import { normalizeUrl } from './fusion/dedupe.js'
import { isAvailable } from './quotaGuard.js'
import { filterSources, type IntentClassification } from './riskGuard.js'
import { duckduckgoAdapter } from './sources/duckduckgoAdapter.js'
import { matchesSourcePolicy } from './sources/registry.js'
import { isChinese, searchWikipedia } from './sources/wikipediaAdapter.js'
import type { RawDoc } from './sources/types.js'

interface Reference {
  title: string
  url: string
  source: string
  snippet: string
}

/** 按排名轮流取不同来源。相同词条常同时出现在维基百科与 DuckDuckGo 中。 */
function formatSources(groups: RawDoc[][], policy: IntentClassification): Reference[] {
  const seen = new Set<string>()
  const sources: Reference[] = []
  const max = Math.max(0, ...groups.map(docs => docs.length))
  for (let rank = 0; rank < max; rank++) {
    for (const group of groups) {
      const doc = group[rank]
      if (!doc || !matchesSourcePolicy(doc.url, policy)) continue
      if (typeof doc.content !== 'string' || typeof doc.title !== 'string') continue
      const title = doc.title.trim().slice(0, 150)
      const summary = doc.content.replace(/\s+/g, ' ').trim()
      if (!title || !summary || localDictCheck(summary).blocked || !filterSources([doc]).length) continue
      const key = normalizeUrl(doc.url)
      if (seen.has(key)) continue
      seen.add(key)
      const snippet = summary.length > 200 ? summary.slice(0, 199).trimEnd() + '…' : summary
      sources.push({ title, url: doc.url, snippet, source: doc.source })
      if (sources.length === 8) return sources
    }
  }
  return sources
}

/** 显式选择免费公开来源，不经适配器注册表自动启用任何已配置的付费服务或数据库。 */
export async function searchReferences(query: string, policy: IntentClassification, client: AbortSignal) {
  const signal = AbortSignal.any([client, AbortSignal.timeout(8000)])
  const wiki = (term: string, lang: 'zh' | 'en') => {
    if (!isAvailable('wikipedia') || signal.aborted) return Promise.reject(new Error('百科暂时不可用'))
    return searchWikipedia(term, lang, 6, signal)
  }
  const zh = wiki(query, 'zh')
  // 中文查询使用首条资料附带的英文词条名。无需翻译接口，也不猜测英文名称。
  const en = isChinese(query)
    ? zh.catch(() => []).then(docs => {
        const term = docs[0]?.meta?.english
        return wiki(typeof term === 'string' && term.trim() ? term : query, 'en')
      })
    : wiki(query, 'en')
  const duck = isAvailable('duckduckgo')
    ? duckduckgoAdapter.search(query, { entityType: 'ITEM', maxResults: 4, signal }).then(r => r.docs)
    : Promise.reject(new Error('DuckDuckGo 暂时不可用'))

  const results = await Promise.allSettled([zh, en, duck])
  client.throwIfAborted()
  const groups = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])
  if (!groups.length) throw new Error('公开来源暂时不可用')
  return formatSources(groups, policy)
}
