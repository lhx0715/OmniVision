import { Router } from 'express'
import { prisma } from '../db.js'
import { authenticated } from '../services/authService.js'

const router = Router()

router.get('/', authenticated(async (_req, res, userId) => {
  const [entities, relations, saved] = await Promise.all([
    prisma.entity.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.relation.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.knowledgeItem.findMany({ where: { userId }, select: { entityName: true } }),
  ])

  const savedEntityNames = new Set(saved.map(item => item.entityName))

  const degreeMap = new Map<string, number>()
  for (const r of relations) {
    degreeMap.set(r.fromEntityId, (degreeMap.get(r.fromEntityId) || 0) + 1)
    degreeMap.set(r.toEntityId, (degreeMap.get(r.toEntityId) || 0) + 1)
  }

  const nodes = entities.map((e) => ({
    id: e.id,
    label: e.name,
    entityType: e.entityType,
    sourceQuery: e.sourceQuery,
    cardIds: e.cardIds,
    degree: degreeMap.get(e.id) || 0,
    isRoot: savedEntityNames.has(e.name),
    createdAt: e.createdAt.toISOString(),
  }))

  const edges = relations.map((r) => ({
    id: r.id,
    source: r.fromEntityId,
    target: r.toEntityId,
    label: r.relationType,
    sourceCardType: r.sourceCardType,
    cardIds:r.cardIds,
    sourceQuery: r.sourceQuery,
    createdAt: r.createdAt.toISOString(),
  }))

  res.json({ success: true, nodes, edges })
}))

router.get('/stats', authenticated(async (_req, res, userId) => {
  const [nodes, edges, byEntityType, byRelationType] = await Promise.all([
    prisma.entity.count({ where: { userId } }),
    prisma.relation.count({ where: { userId } }),
    prisma.entity.groupBy({
      by: ['entityType'],
      where: { userId },
      _count: { _all: true },
    }),
    prisma.relation.groupBy({
      by: ['relationType'],
      where: { userId },
      _count: { relationType: true },
      orderBy: { _count: { relationType: 'desc' } },
      take: 10,
    }),
  ])

  res.json({
    success: true,
    stats: {
      nodes,
      edges,
      byEntityType: byEntityType.reduce((acc, r) => ({ ...acc, [r.entityType ?? 'null']: r._count._all }), {}),
      byRelationType: byRelationType.reduce((acc, r) => ({ ...acc, [r.relationType]: r._count.relationType }), {}),
    },
  })
}))

router.post('/merge', authenticated(async (req, res, userId) => {
  const { sourceId, targetId } = req.body ?? {}
  if (typeof sourceId !== 'string' || !sourceId || typeof targetId !== 'string' || !targetId || sourceId === targetId) {
    res.status(400).json({ success: false, error: '请选择两个不同的节点' })
    return
  }

  const merged = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`
    const pair = await tx.entity.findMany({ where: { userId, id: { in: [sourceId, targetId] } } })
    if (pair.length !== 2) return false
    await tx.entity.update({where:{id:targetId},data:{hasLegacy:pair.some(e=>e.hasLegacy),cardIds:[...new Set(pair.flatMap(e=>e.cardIds))]}})

    // 改写前先移出源节点的边，避免唯一约束阻止合并两个具有共同邻居的节点。
    const where = { userId, OR: [{ fromEntityId: sourceId }, { toEntityId: sourceId }] }
    const edges = await tx.relation.findMany({ where })
    const rewritten = edges.map(edge => ({
      ...edge,
      fromEntityId: edge.fromEntityId === sourceId ? targetId : edge.fromEntityId,
      toEntityId: edge.toEntityId === sourceId ? targetId : edge.toEntityId,
    })).filter(edge => edge.fromEntityId !== edge.toEntityId)

    await tx.relation.deleteMany({ where })
    for (const edge of rewritten) {
      const {fromEntityId,toEntityId,relationType} = edge
      const prior = await tx.relation.findFirst({where:{userId,fromEntityId,toEntityId,relationType}})
      if (prior) await tx.relation.update({where:{id:prior.id},data:{hasLegacy:edge.hasLegacy||prior.hasLegacy,cardIds:[...new Set([...edge.cardIds,...prior.cardIds])]}})
      else await tx.relation.create({data:edge})
    }
    await tx.entity.delete({ where: { id: sourceId, userId } })
    return true
  }, { isolationLevel: 'Serializable' })

  if (!merged) {
    res.status(404).json({ success: false, error: '节点不存在或无权操作' })
    return
  }
  res.json({ success: true })
}))

export default router
