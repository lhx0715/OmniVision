/** 按站点来源和时间估计参考价值。同一页面被多个搜索引擎收录不会提高可信度。 */
import type { IntelSource } from '@shared/types.js'
import type { RawDoc } from '../sources/types.js'
import { getDomainWeight } from './domainAuthority.js'

export type Confidence = 'high' | 'medium' | 'low'

/** 一年毫秒数（用于新鲜度判定） */
const YEAR_MS = 365 * 24 * 60 * 60 * 1000

/** 解析 publishedAt 为时间戳；失败返回 null */
function parseTimestamp(publishedAt?: string): number | null {
  if (!publishedAt || typeof publishedAt !== 'string') return null
  const t = Date.parse(publishedAt)
  return Number.isNaN(t) ? null : t
}

export function computeDocConfidence(doc: Pick<RawDoc, 'url' | 'publishedAt'>): Confidence {
  const { weight, label } = getDomainWeight(doc.url)
  if (weight >= 1.4 || label === 'official-doc') return 'high'
  const ts = parseTimestamp(doc.publishedAt)
  const now = Date.now()
  if (ts !== null && ts <= now && now - ts < YEAR_MS && weight >= 1) return 'medium'
  return 'low'
}

export function enrichSourcesWithConfidence(sources: IntelSource[]): IntelSource[] {
  return sources.map(source => ({
    ...source, confidence: computeDocConfidence(source), sourceCount: 1,
  }))
}

/**
 * 统计 high 置信度占比（PRD-01 验收标准：≥ 40%）。
 * 供日志/调试/未来仪表盘用。
 */
export function confidenceStats(sources: IntelSource[]): {
  total: number
  high: number
  medium: number
  low: number
  highRatio: number
} {
  let high = 0
  let medium = 0
  let low = 0
  for (const s of sources) {
    if (s.confidence === 'high') high++
    else if (s.confidence === 'medium') medium++
    else low++
  }
  const total = sources.length
  return {
    total,
    high,
    medium,
    low,
    highRatio: total > 0 ? high / total : 0,
  }
}
