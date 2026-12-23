import { Router } from 'express'
import { z } from 'zod'
import { DEMO_TOPICS } from '../../../shared/demo.js'
import { classifyIntentAsync, getClarifyOptionsAsync } from '../services/intentRouter.js'
import { hasLLM, generateIntelCardsWithAgent } from '../services/llmEngine.js'
import { demoOptions, findDemo } from '../services/mockEngine.js'
import { classifyIntent } from '../services/riskGuard.js'
import { searchReferences } from '../services/references.js'
import { makeFinalCacheKey, getFinalCached, setFinalCache, type CachedIntelResult } from '../services/finalCardCache.js'
import { entitySchema, querySchema, withEventStream, type Emit } from '../services/eventStream.js'
import type { EntityType } from '@shared/types.js'

const router = Router()

router.get('/references', async (req, res): Promise<void> => {
  const input = querySchema.safeParse(req.query.q)
  if (!input.success) {
    res.status(400).json({ success: false, error: '请输入 1 至 200 字的检索词。' })
    return
  }

  const client = new AbortController()
  const cancel = () => client.abort()
  res.once('close', cancel)
  try {
    const policy = await classifyIntent(input.data, client.signal, true)
    if (policy.intent === 'A') {
      res.status(403).json({ success: false, error: policy.blockReason })
      return
    }
    const sources = await searchReferences(input.data, policy, client.signal)
    res.json({ success: true, sources })
  } catch {
    if (!client.signal.aborted) res.status(503).json({ success: false, error: '公开资料服务暂时不可用，请稍后重试。' })
  } finally {
    res.off('close', cancel)
    cancel()
  }
})

const requestSchema = z.object({
  query: querySchema,
  entityType: entitySchema.optional(),
  refresh: z.boolean().optional(),
})

function sendResult(
  emit: Emit,
  entityType: EntityType,
  result: CachedIntelResult,
  cache?: { generatedAt: number; stale: boolean },
) {
  if (result.sources.length) emit({ sources: result.sources })
  if (result.sourceStats) emit({ source_stats: result.sourceStats })
  if (result.images.length) emit({ images: result.images })
  for (const { cardType, payload } of result.cards) emit({ cardType, payload })
  emit({
    done: true, entityType,
    cached: !!cache, stale: cache?.stale ?? false, generatedAt: cache?.generatedAt ?? result.generatedAt,
  })
}

router.post('/', async (req, res): Promise<void> => {
  const input = requestSchema.safeParse(req.body)
  if (!input.success) {
    const first = input.error.issues[0]
    const error = first.path[0] === 'query' && first.code === 'too_big'
      ? first.message : '请输入有效的查询内容和实体类型。'
    res.status(400).json({ success: false, error })
    return
  }

  const { query, entityType, refresh } = input.data
  await withEventStream(res, async (emit, client) => {
    // Vercel 函数最多运行 60 秒，留出时间写入可恢复的终止事件。
    const signal = process.env.VERCEL
      ? AbortSignal.any([client, AbortSignal.timeout(55000)])
      : client
    const intent = await classifyIntent(query, signal)
    signal.throwIfAborted()
    if (intent.intent === 'A') {
      emit({ blocked: true, reason: intent.blockReason, layer: intent.layer })
      return
    }

    // 演示路径不读取数据库，不写入实时缓存，也不将未知主题套用模板。
    if (!hasLLM()) {
      emit({ engine: 'mock' })
      const demo = findDemo(query, entityType)
      if (demo) {
        sendResult(emit, demo.entityType, demo)
      } else {
        const options = demoOptions(query)
        if (options.length) emit({ needsClarify: true, options })
        else emit({
          error: true, code: 'DEMO_UNAVAILABLE',
          message: `本地示例中没有该主题。可试试${DEMO_TOPICS.join('、')}，或配置模型后检索更多内容。`,
        })
      }
      return
    }

    emit({ engine: 'live' })
    const finalType = entityType ?? await classifyIntentAsync(query, signal)
    signal.throwIfAborted()
    if (!finalType) {
      emit({ needsClarify: true, options: await getClarifyOptionsAsync(query, signal) })
      return
    }

    const key = makeFinalCacheKey(query, finalType, intent)
    const cached = await getFinalCached(key, true)
    signal.throwIfAborted()
    if (cached && !cached.stale && !refresh) {
      sendResult(emit, finalType, cached, cached)
      return
    }

    try {
      const result = await generateIntelCardsWithAgent(
        query, finalType, { ...intent, signal, refresh }, event => emit({ ...event }),
      )
      signal.throwIfAborted()
      sendResult(emit, finalType, { ...result, generatedAt: Date.now() })
      await setFinalCache(key, query, finalType, result)
    } catch (error) {
      if (client.aborted) return
      if (cached) {
        // 主动刷新失败时，即使数据库快照尚未到期，也要提示本次没有获取新结果。
        sendResult(emit, finalType, cached, { generatedAt: cached.generatedAt, stale: true })
        return
      }
      if (signal.aborted) {
        emit({ error: true, code: 'RESEARCH_TIMEOUT', message: '本次检索超时，请稍后重试。' })
        return
      }
      const noSources = error instanceof Error && error.message === 'NO_SOURCES'
      emit({
        error: true,
        code: noSources ? 'NO_SOURCES' : 'RESEARCH_FAILED',
        message: noSources
          ? '没有找到可核对的资料，请换用更具体的名称或检查搜索源配置。'
          : '未能生成可靠的报告，请稍后重试或检查模型配置。',
      })
    }
  })
})

export default router
