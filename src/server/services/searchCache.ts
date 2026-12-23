import crypto from 'crypto'
import { prisma } from '../db.js'
import type { AdapterSearchResult, SearchOpts, SourceName } from './sources/types.js'

const TTL_MS = 24 * 60 * 60 * 1000
let nextCleanup = 0

export function makeCacheKey(
  query: string,
  source: SourceName,
  opts: SearchOpts,
): string {
  const parts = [
    'docs-v2', opts.entityType,
    `q=${query}`,
    `s=${source}`,
    `m=${opts.maxResults ?? ''}`,
    `d=${opts.dimension ?? ''}`,
    `inc=${(opts.includeDomains ?? []).slice().sort().join(',')}`,
    `exc=${(opts.excludeDomains ?? []).slice().sort().join(',')}`,
  ]
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex')
}

export async function getCached(cacheKey: string): Promise<AdapterSearchResult | null> {
  if (!prisma) return null
  try {
    const row = await prisma.searchCache.findUnique({
      where: { cacheKey },
    })

    if (!row) return null

    if (Date.now() - row.createdAt.getTime() >= TTL_MS) return null

    const docs = JSON.parse(row.docsJson) as AdapterSearchResult['docs']
    const images = row.imagesJson ? (JSON.parse(row.imagesJson) as string[]) : undefined
    if (!Array.isArray(docs) || (images && !Array.isArray(images))) return null
    const answer = row.answer ?? undefined

    return { docs, images, answer }
  } catch {
    console.warn('[searchCache] 读取缓存失败，降级为真实搜索')
    return null
  }
}

export async function setCache(
  cacheKey: string,
  query: string,
  source: SourceName,
  dimension: SearchOpts['dimension'],
  result: AdapterSearchResult,
): Promise<void> {
  if (!prisma || (!result.docs.length && !result.images?.length)) return
  try {
    const data = {
      query, source, dimension,
      docsJson: JSON.stringify(result.docs),
      imagesJson: result.images ? JSON.stringify(result.images) : null,
      answer: result.answer ?? null,
      createdAt: new Date(),
    }
    await prisma.searchCache.upsert({ where: { cacheKey }, update: data, create: { cacheKey, ...data } })
  } catch {
    console.warn('[searchCache] 写入缓存失败，不影响搜索')
  }
}

/** 最多每小时清理一次到期的搜索缓存。最终结果的保留期另算。 */
export async function cleanExpired(): Promise<void> {
  const now = Date.now()
  if (!prisma || now < nextCleanup) return
  nextCleanup = now + 3600000
  try {
    await prisma.searchCache.deleteMany({ where: { createdAt: { lte: new Date(now - TTL_MS) } } })
  } catch {
    console.warn('[searchCache] 清理过期记录失败')
  }
}
