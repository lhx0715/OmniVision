import { Router, type RequestHandler } from 'express'
import type { z } from 'zod'
import { localDictCheck } from '../../../shared/riskDict.js'
import { analysisRequest, analyzeStudy, semanticRank, semanticRequest, studyCapabilities } from '../services/studyAnalysis.js'

const router = Router()
router.get('/capabilities', (_req, res) => res.json(studyCapabilities()))

function task<T extends {question?: string}>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  capability: keyof ReturnType<typeof studyCapabilities>,
  run: (data: T, signal: AbortSignal) => Promise<unknown>,
): RequestHandler {
  return async (req, res) => {
    const data = schema.safeParse(req.body)
    if (!data.success) {
      res.status(400).json({ error: '请明确同意发送所选片段，并检查问题与片段长度。' })
      return
    }
    if (!studyCapabilities()[capability]) {
      res.status(503).json({ error: '服务未配置，可以继续使用本地检索。' })
      return
    }
    if (localDictCheck(data.data.question).blocked) {
      res.status(403).json({ error: '请修改问题后重试。' })
      return
    }
    const controller = new AbortController()
    const stop = () => controller.abort()
    res.once('close', stop)
    try {
      const result = await run(data.data, controller.signal)
      if (!controller.signal.aborted) res.json(result)
    } catch {
      if (!controller.signal.aborted) res.status(502).json({ error: '模型未返回可用结果。' })
    } finally {
      res.removeListener('close', stop)
      stop()
    }
  }
}

router.post('/semantic', task(semanticRequest, 'semantic', semanticRank))
router.post('/analyze', task(analysisRequest, 'analysis', analyzeStudy))
export default router
