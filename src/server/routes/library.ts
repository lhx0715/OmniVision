import { sourceSchema } from '../../../shared/watch.js'
import { Router } from 'express'
import { z } from 'zod'
import { prisma, uuid } from '../db.js'
import { authenticated } from '../services/authService.js'
import { extractGraphFromCard } from '../services/graphExtractor.js'
import { entitySchema } from '../services/eventStream.js'
import { cardSchemas, cardTypes } from '../services/cardSchemas.js'
import type { CardData } from '@shared/types.js'

const router = Router()
const cardTypeSchema = z.enum([cardTypes[0], ...cardTypes.slice(1)])
const location = z.object({ folderId: z.string().trim().min(1).max(255).nullable() })
const itemSchema = z.object({
  sourceQuery: z.string().trim().min(1).max(500),
  entityName: z.string().trim().min(1).max(255),
  entityType: entitySchema.nullish(),
  cardType: cardTypeSchema,
  cardPayload: z.unknown(),
  sources: z.array(sourceSchema).max(100).optional(),
  folderId: location.shape.folderId.optional(),
})

async function canUseFolder(userId: string, folderId?: string | null) {
  if (!folderId) return true
  const folder = await prisma.knowledgeFolder.findUnique({ where: { id: folderId, userId }, select: { id: true } })
  return Boolean(folder)
}

router.post('/', authenticated(async (req, res, userId) => {
  const parsed = itemSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ success: false, error: '请提供完整有效的收藏信息' })
    return
  }
  const { sourceQuery, entityName, entityType, cardType, folderId } = parsed.data
  const payload = cardSchemas[cardType].safeParse(parsed.data.cardPayload)
  if (!payload.success) {
    res.status(400).json({ success: false, error: '无法识别卡片内容，请重新搜索后收藏' })
    return
  }
  const cardPayload = payload.data as CardData
  if (!await canUseFolder(userId, folderId)) {
    res.status(404).json({ success: false, error: '文件夹不存在或无权操作' })
    return
  }

  const id = uuid()
  await prisma.knowledgeItem.create({
    data: { id, userId, folderId, sourceQuery, entityName, entityType, cardType, sourcesJson:JSON.stringify(parsed.data.sources ?? []), cardPayload: JSON.stringify(cardPayload) },
  })
  await extractGraphFromCard(userId, id, {
    sourceQuery,
    entityName,
    entityType: entityType ?? null,
    cardType,
    cardPayload,
  }).then(() => res.json({success:true, id, indexed:true}), () => {
    console.warn('[library] 卡片已收藏，图谱抽取失败')
    res.json({success:true, id, indexed:false})
  })
}))

const querySchema = z.object({
  ids: z.preprocess(value=>typeof value==='string'?[value]:value,z.array(z.string().min(1).max(128)).min(1).max(6)).optional(),
  cardType: cardTypeSchema.optional(),
  entityType: entitySchema.optional(),
  q: z.string().trim().max(500).optional(),
  folderId: z.string().max(255).optional(),
})

router.get('/', authenticated(async (req, res, userId) => {
  const parsed = querySchema.safeParse(req.query)
  if (!parsed.success) {
    res.status(400).json({ success: false, error: '请检查筛选条件' })
    return
  }
  const { cardType, entityType, q, folderId, ids } = parsed.data
  // PostgreSQL ILIKE 中 % 和 _ 是通配符。按用户输入原文查找，数据库仅返回匹配项。
  const match = q ? { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const } : null
  const items = await prisma.knowledgeItem.findMany({
    where: {
      userId,
      cardType,
      id:ids?{in:ids}:undefined,
      entityType,
      folderId: folderId === 'null' ? null : folderId,
      OR: match ? [{ entityName: match }, { sourceQuery: match }, { cardPayload: match }] : undefined,
    },
    orderBy: { savedAt: 'desc' },
    select: { id: true, sourceQuery: true, entityName: true, entityType: true, cardType: true, cardPayload: true, sourcesJson:true, savedAt: true, folderId: true },
  })
  res.json({ success: true, items: items.map(({sourcesJson,...item}) => ({ ...item, sources:JSON.parse(sourcesJson), cardPayload: JSON.parse(item.cardPayload) })) })
}))

router.get('/stats', authenticated(async (_req, res, userId) => {
  const [byCardType, byEntityType, entities, relations] = await Promise.all([
    prisma.knowledgeItem.groupBy({ by: ['cardType'], where: { userId }, _count: { _all: true } }),
    prisma.knowledgeItem.groupBy({ by: ['entityType'], where: { userId }, _count: { _all: true } }),
    prisma.entity.count({ where: { userId } }),
    prisma.relation.count({ where: { userId } }),
  ])

  res.json({
    success: true,
    stats: {
      totalItems: byCardType.reduce((sum, row) => sum + row._count._all, 0),
      totalEntities: entities,
      totalRelations: relations,
      byCardType: Object.fromEntries(byCardType.map(row => [row.cardType, row._count._all])),
      byEntityType: Object.fromEntries(byEntityType.map(row => [row.entityType ?? 'null', row._count._all])),
    },
  })
}))

// 移出文件夹只修改归属，保留卡片和收藏时间。
router.patch('/:id', authenticated(async (req, res, userId) => {
  const parsed = location.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ success: false, error: '请指定目标文件夹，或传入 null 移至未分类' })
    return
  }
  const { folderId } = parsed.data
  if (!await canUseFolder(userId, folderId)) {
    res.status(404).json({ success: false, error: '文件夹不存在或无权操作' })
    return
  }
  const result = await prisma.knowledgeItem.updateMany({
    where: { id: req.params.id, userId },
    data: { folderId },
  })
  if (!result.count) {
    res.status(404).json({ success: false, error: '条目不存在或无权操作' })
    return
  }
  res.json({ success: true })
}))

router.delete('/:id', authenticated(async (req, res, userId) => {
  const id = req.params.id
  const result = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`
    const deleted = await tx.knowledgeItem.deleteMany({where:{id,userId}})
    if (!deleted.count) return deleted
    // 只回收明确由这张卡片生成且已无其他证据的边，不误删旧版无来源记录。
    await tx.relation.deleteMany({where:{userId,hasLegacy:false,cardIds:{equals:[id]}}})
    await tx.$executeRaw`UPDATE relations SET card_ids=array_remove(card_ids, ${id}) WHERE user_id=${userId} AND ${id}=ANY(card_ids)`
    await tx.$executeRaw`DELETE FROM entities AS e WHERE e.user_id=${userId} AND NOT e.has_legacy AND e.card_ids=ARRAY[${id}]::text[]
      AND NOT EXISTS (SELECT 1 FROM relations AS r WHERE r.user_id=${userId}
        AND (r.from_entity_id=e.id OR r.to_entity_id=e.id))`
    await tx.$executeRaw`UPDATE entities SET card_ids=array_remove(card_ids, ${id}) WHERE user_id=${userId} AND ${id}=ANY(card_ids)`
    return deleted
  })
  if (!result.count) {
    res.status(404).json({ success: false, error: '条目不存在或无权操作' })
    return
  }
  res.json({ success: true })
}))

export default router
