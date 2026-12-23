import { fetchWithTimeout } from '../httpUtils.js'
import { markRateLimited, parseRetryAfter } from '../quotaGuard.js'
import type { SourceAdapter, RawDoc } from './types.js'

interface Page {
  title?: string
  extract?: string
  index?: number
  pageprops?: { disambiguation?: string }
  langlinks?: { lang: string; title: string }[]
}

export const isChinese = (query: string) => /\p{Script=Han}/u.test(query)

/** 一次 MediaWiki 请求同时取排名、导语和英文对应词条，跳过消歧义页和空白条目。 */
export async function searchWikipedia(
  query: string, lang: 'zh' | 'en', limit: number, signal?: AbortSignal,
): Promise<RawDoc[]> {
  const origin = `https://${lang}.wikipedia.org`
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2',
    generator: 'search', gsrsearch: query, gsrlimit: '8', gsrnamespace: '0',
    prop: 'extracts|pageprops', exintro: '1', explaintext: '1', exlimit: '8',
    ppprop: 'disambiguation',
  })
  if (lang === 'zh') {
    params.set('variant', 'zh-cn')
    params.set('prop', 'extracts|pageprops|langlinks')
    params.set('lllang', 'en')
    params.set('lllimit', '8')
  }
  const response = await fetchWithTimeout(`${origin}/w/api.php?${params}`, {
    headers: { 'User-Agent': 'OmniVision/1.0 (https://github.com/lhx0715/OmniVision)' },
    signal,
  }, 5000)
  if (!response.ok) {
    await response.body?.cancel()
    if (response.status === 429) markRateLimited('wikipedia', parseRetryAfter(response))
    throw new Error('百科检索暂时不可用')
  }
  const data: { query?: { pages?: Page[] }; error?: unknown } = await response.json()
  if (data.error) throw new Error('百科检索暂时不可用')
  const docs: RawDoc[] = []
  const pages = data.query?.pages ?? []
  const exact = (page: Page) => page.title?.toLowerCase() === query.toLowerCase() ? 0 : (page.index ?? 9)
  pages.sort((a, b) => exact(a) - exact(b))
  for (const page of pages) {
    if (!page.title || !page.extract?.trim() || page.pageprops?.disambiguation !== undefined) continue
    docs.push({
      title: page.title,
      content: page.extract.trim().slice(0, 2000),
      url: `${origin}/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
      source: 'wikipedia', rank: docs.length, lang,
      meta: { english: page.langlinks?.find(link => link.lang === 'en')?.title },
    })
    if (docs.length >= limit) break
  }
  return docs
}

export const wikipediaAdapter: SourceAdapter = {
  name: 'wikipedia',
  supports: (_, dimension) => dimension === 'verdict',
  async search(query, opts) {
    const docs = await searchWikipedia(query, isChinese(query) ? 'zh' : 'en', 1, opts.signal)
    return { docs }
  },
}
