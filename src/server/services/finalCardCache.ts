/** 只缓存模型根据检索资料生成的结果。健康缓存保留一天，服务失败时最多回读七天前的快照。 */
import crypto from 'node:crypto'
import { z } from 'zod'
import { prisma } from '../db.js'
import type { EntityType, IntelCard, IntelSource, SourceStats } from '@shared/types.js'
import { parseCards } from './cardSchemas.js'
import { modelConfig } from './llmClient.js'

const DAY = 86_400_000

export interface CachedIntelResult {
  cards: IntelCard[]
  sources: IntelSource[]
  images: string[]
  sourceStats: SourceStats | null
  generatedAt?: number
}

export function makeFinalCacheKey(
  query: string,
  entityType: EntityType,
  intent: { includeDomains?: string[]; excludeDomains?: string[] },
): string {
  const { LLM_MODEL, LLM_BASE_URL } = modelConfig()
  // 旧版缓存可能包含模拟数据，使用独立命名空间防止作为实时报告重放。
  const parts = [
    'live-v2', LLM_BASE_URL, LLM_MODEL, query, entityType,
    [...(intent.includeDomains ?? [])].sort(), [...(intent.excludeDomains ?? [])].sort(),
  ]
  return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

const webUrl = z.string().url().regex(/^https?:\/\//i)
const source = z.object({
  title: z.string().min(1), url: webUrl, source: z.string().optional(), publishedAt: z.string().optional(),
  confidence: z.enum(['high', 'medium', 'low']).optional(), sourceCount: z.number().optional(),
})
const stats = z.object({
  totalSources: z.number(), bySource: z.record(z.number()), coveredDimensions: z.array(z.string()),
  timeSpan: z.object({ earliest: z.string().optional(), latest: z.string().optional() }).optional(),
})

export async function getFinalCached(
  cacheKey: string,
  allowExpired = false,
): Promise<(CachedIntelResult & { generatedAt: number; stale: boolean }) | null> {
  if (!prisma) return null
  try {
    const row = await prisma.finalCardCache.findUnique({ where: { cacheKey } })
    if (!row) return null

    const generatedAt = row.createdAt.getTime()
    const age = Date.now() - generatedAt
    if (age >= (allowExpired ? 7 : 1) * DAY) return null

    const raw = z.array(z.object({ cardType: z.string(), payload: z.unknown() })).parse(JSON.parse(row.cardsJson))
    return {
      generatedAt, stale: age >= DAY,
      cards: parseCards(Object.fromEntries(raw.map(card => [card.cardType, card.payload]))),
      sources: z.array(source).min(1).parse(JSON.parse(row.sourcesJson)) as IntelSource[],
      images: z.array(webUrl).parse(JSON.parse(row.imagesJson)),
      sourceStats: row.sourceStatsJson ? stats.parse(JSON.parse(row.sourceStatsJson)) as SourceStats : null,
    }
  } catch {
    console.warn('[finalCardCache] 读取失败，改为实时生成')
    return null
  }
}

export async function setFinalCache(
  cacheKey: string,
  query: string,
  entityType: EntityType,
  result: CachedIntelResult,
): Promise<void> {
  if (!prisma || !result.sources.length) return
  try {
    const data = {
      query, entityType,
      cardsJson: JSON.stringify(result.cards),
      sourcesJson: JSON.stringify(result.sources),
      imagesJson: JSON.stringify(result.images),
      sourceStatsJson: result.sourceStats ? JSON.stringify(result.sourceStats) : null,
      createdAt: new Date(),
    }
    await prisma.finalCardCache.upsert({ where: { cacheKey }, update: data, create: { cacheKey, ...data } })
  } catch {
    console.warn('[finalCardCache] 写入失败，不影响搜索')
  }
}
