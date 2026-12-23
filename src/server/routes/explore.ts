import { Router } from 'express'
import { z } from 'zod'
import { authenticated } from '../services/authService.js'
import {
  createSession,
  listSessions,
  updateSession,
  deleteSession,
  getSessionGraph,
  deleteStep,
} from '../services/exploreGraph.js'
import { discoverAndMerge } from '../services/relationDiscovery.js'
import { hasLLM } from '../services/llmEngine.js'
import { entitySchema, withEventStream } from '../services/eventStream.js'
import type { EntityType } from '@shared/types.js'

const router = Router()
const titleSchema = z.string().trim().min(1).max(255)
const sessionSchema = z.object({
  title: titleSchema.optional(),
  seedLabel: titleSchema,
  seedEntityType: entitySchema.nullish(),
  seedFrom: z.string().trim().max(255).optional(),
})
const updateSchema = z.object({
  title: titleSchema.optional(),
  status: z.enum(['active', 'archived']).optional(),
})

router.get('/sessions', authenticated(async (_req, res, userId) => {
  const sessions = await listSessions(userId)
  res.json({ success: true, sessions })
}))

router.post('/sessions', authenticated(async (req, res, userId) => {
  const parsed = sessionSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ success: false, error: '请填写有效的探索主题' })
    return
  }

  const session = await createSession(userId, { ...parsed.data, seedLabel: parsed.data.seedLabel })
  res.json({ success: true, session })
}))

router.get('/sessions/:id', authenticated(async (req, res, userId) => {
  const data = await getSessionGraph(userId, req.params.id)
  if (!data.session) {
    res.status(404).json({ success: false, error: '会话不存在' })
    return
  }
  res.json({ success: true, ...data })
}))

router.patch('/sessions/:id', authenticated(async (req, res, userId) => {
  const parsed = updateSchema.safeParse(req.body)
  if (!parsed.success || !Object.keys(parsed.data).length) {
    res.status(400).json({ success: false, error: '请提供有效的会话标题或状态' })
    return
  }
  const ok = await updateSession(userId, req.params.id, parsed.data)
  if (!ok) {
    res.status(404).json({ success: false, error: '会话不存在或无更新' })
    return
  }
  res.json({ success: true })
}))

router.delete('/sessions/:id', authenticated(async (req, res, userId) => {
  const ok = await deleteSession(userId, req.params.id)
  if (!ok) {
    res.status(404).json({ success: false, error: '会话不存在' })
    return
  }
  res.json({ success: true })
}))

router.delete('/sessions/:id/steps/:index', authenticated(async (req, res, userId) => {
  const sessionId = req.params.id
  const stepIndex = Number(req.params.index)
  if (!Number.isInteger(stepIndex) || stepIndex < 1 || stepIndex > 2147483647) {
    res.status(400).json({ success: false, error: '步数必须为正整数' })
    return
  }

  const ok = await deleteStep(userId, sessionId, stepIndex)
  if (!ok) {
    res.status(404).json({ success: false, error: '该步不存在' })
    return
  }
  const data = await getSessionGraph(userId, sessionId)
  res.json({ success: true, ...data })
}))

router.post('/sessions/:id/ask', authenticated(async (req, res, userId) => {
  const sessionId = req.params.id
  const { targetNodeId, question } = req.body ?? {}
  if (typeof targetNodeId !== 'string' || !targetNodeId) {
    res.status(400).json({ success: false, error: '请选择目标节点' })
    return
  }
  if (typeof question !== 'string' || !question.trim() || question.length > 1000) {
    res.status(400).json({ success: false, error: '请输入 1 至 1000 个字符的问题' })
    return
  }
  if (!hasLLM()) {
    await withEventStream(res, async emit => {
      emit({ error: true, message: '图谱追问需要配置实时检索模型。' })
    })
    return
  }

  const { session, nodes, edges } = await getSessionGraph(userId, sessionId)
  if (!session) {
    res.status(404).json({ success: false, error: '会话不存在' })
    return
  }

  const byId = new Map(nodes.map(node => [node.id, node]))
  const targetNode = byId.get(targetNodeId)
  if (!targetNode) {
    res.status(404).json({ success: false, error: '目标节点不存在' })
    return
  }

  const targetEntityType = (targetNode.entityType || 'ITEM') as EntityType
  const neighborLabels = edges
    .filter(e => e.fromNodeId === targetNodeId || e.toNodeId === targetNodeId)
    .map(e => byId.get(e.fromNodeId === targetNodeId ? e.toNodeId : e.fromNodeId)?.label)
    .filter((label): label is string => Boolean(label))

  await withEventStream(res, async emit => {
    const step = session.stepCount + 1
    const result = await discoverAndMerge(
      userId,
      sessionId,
      targetNodeId,
      targetNode.label,
      targetEntityType,
      question.trim(),
      step,
      neighborLabels,
      (stage, data) => {
        if (stage === 'newNode' || stage === 'newEdge') emit({ [stage]: data })
        else emit({ stage, step, data })
      },
    )
    emit({ stepSummary: result.answerSummary, sources: result.sources, step })
    emit({ done: true, step, addedNodes: result.addedNodes.length, addedEdges: result.addedEdges.length })
  })
}))

export default router
