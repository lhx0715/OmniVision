/** DuckDuckGo Instant Answer 只提供部分词条和相关主题，未命中时可为空。 */
import type { SourceAdapter, AdapterSearchResult, RawDoc, SearchOpts } from './types.js'
import { fetchWithTimeout } from '../httpUtils.js'
import { markRateLimited, parseRetryAfter, recordSuccess } from '../quotaGuard.js'

interface DDGRelatedTopic {
  Text?: string
  FirstURL?: string
  Icon?: { URL?: string }
  Topics?: DDGRelatedTopic[] // 嵌套分类
}

interface DDGResponse {
  AbstractText?: string
  AbstractURL?: string
  AbstractSource?: string
  Heading?: string
  RelatedTopics?: DDGRelatedTopic[]
  Definition?: string
  DefinitionURL?: string
  Answer?: string
  AnswerType?: string
}

const DDG_URL = 'https://api.duckduckgo.com/'
const DEFAULT_MAX = 6

export const duckduckgoAdapter: SourceAdapter = {
  name: 'duckduckgo',

  supports(_entity, dimension): boolean {
    // Instant Answer 适用于原始实体名称，避免重复发送长尾查询。
    return dimension === 'verdict'
  },

  async search(query: string, opts: SearchOpts): Promise<AdapterSearchResult> {
    const maxResults = opts.maxResults ?? DEFAULT_MAX
    const params = new URLSearchParams({
      q: query,
      format: 'json',
      no_html: '1',
      skip_disambig: '1',
      no_redirect: '1',
    })

    const res = await fetchWithTimeout(
      `${DDG_URL}?${params.toString()}`,
      { signal: opts.signal, headers: { Accept: 'application/json' } },
      4000,
    )
    if (!res.ok) {
      if (res.status === 429 || res.status === 503) {
        markRateLimited('duckduckgo', parseRetryAfter(res), `HTTP ${res.status}`)
      }
      await res.body?.cancel()
      throw new Error('DuckDuckGo 暂时不可用')
    }
    const data: DDGResponse = await res.json()
    const docs: RawDoc[] = []

    // 1) Abstract：主即时答案（权威摘要）
    if (data.AbstractText && data.AbstractText.length > 0) {
      docs.push({
        title: data.Heading ?? query,
        url: data.AbstractURL ?? '',
        content: data.AbstractText,
        source: 'duckduckgo',
        rank: 0,
        meta: data.AbstractSource ? { source: data.AbstractSource } : undefined,
      })
    }

    // 2) Definition：备用定义
    if (docs.length < maxResults && data.Definition && data.Definition.length > 0) {
      docs.push({
        title: data.Heading ?? query,
        url: data.DefinitionURL ?? '',
        content: data.Definition,
        source: 'duckduckgo',
        rank: docs.length,
      })
    }

    // 3) RelatedTopics：相关条目（递归展开嵌套分类）
    if (docs.length < maxResults && data.RelatedTopics) {
      const flatten = (topics: DDGRelatedTopic[], out: DDGRelatedTopic[]): void => {
        for (const t of topics) {
          if (docs.length + out.length >= maxResults) break
          if (t.Text && t.FirstURL) {
            out.push(t)
          } else if (t.Topics && t.Topics.length > 0) {
            flatten(t.Topics, out)
          }
        }
      }
      const related: DDGRelatedTopic[] = []
      flatten(data.RelatedTopics, related)
      for (const t of related) {
        if (docs.length >= maxResults) break
        docs.push({
          title: t.Text?.slice(0, 80) ?? query,
          url: t.FirstURL ?? '',
          content: t.Text ?? '',
          source: 'duckduckgo',
          rank: docs.length,
        })
      }
    }

    recordSuccess('duckduckgo')
    return { docs }
  },
}
