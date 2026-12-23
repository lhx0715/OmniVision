import { Router } from 'express'
import { z } from 'zod'
import { prisma, uuid } from '../db.js'
import { authenticated } from '../services/authService.js'
import { generateFolderGraph, getFolderGraph } from '../services/folderGraphGenerator.js'

const router = Router()

const folderSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(2000).nullish(),
  color: z.string().trim().max(64).nullish(),
})

router.get('/', authenticated(async (_req, res, userId) => {
  const folders = await prisma.knowledgeFolder.findMany({
    where: { userId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: {
      _count: { select: { items: { where: { userId } } } },
      graph: {
        select: { id: true, nodeCount: true, edgeCount: true, version: true, generatedAt: true },
      },
    },
  })
  res.json({
    success: true,
    folders: folders.map(({ id, name, description, color, sortOrder, createdAt, updatedAt, _count, graph }) => ({
      id, name, description, color, sortOrder, createdAt, updatedAt, itemCount: _count.items, graph,
    })),
  })
}))

router.post('/', authenticated(async (req, res, userId) => {
  const parsed = folderSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ success: false, error: '请填写有效的文件夹信息，名称为 1 至 100 个字符' })
    return
  }
  const { name, description, color } = parsed.data

  try {
    const folder = await prisma.knowledgeFolder.create({
      data: { id: uuid(), userId, name, description: description || null, color: color || null },
      select: { id: true, name: true, description: true, color: true, sortOrder: true, createdAt: true, updatedAt: true },
    })
    res.json({ success: true, folder: { ...folder, itemCount: 0, graph: null } })
  } catch (error) {
    if ((error as { code?: string }).code !== 'P2002') throw error
    res.status(409).json({ success: false, error: '同名文件夹已存在' })
  }
}))

router.patch('/:id', authenticated(async (req, res, userId) => {
  const { id } = req.params
  const parsed = folderSchema.partial().safeParse(req.body)
  if (!parsed.success || !Object.keys(parsed.data).length) {
    res.status(400).json({ success: false, error: '请填写有效的文件夹信息' })
    return
  }
  const data = parsed.data
  if (data.description === '') data.description = null
  if (data.color === '') data.color = null

  try {
    const result = await prisma.knowledgeFolder.updateMany({ where: { id, userId }, data: { ...data, updatedAt: new Date() } })
    if (result.count === 0) {
      res.status(404).json({ success: false, error: '文件夹不存在或无权操作' })
      return
    }
    res.json({ success: true })
  } catch (error) {
    if ((error as { code?: string }).code !== 'P2002') throw error
    res.status(409).json({ success: false, error: '同名文件夹已存在' })
  }
}))

// 卡片保留为未分类，图谱快照由数据库级联删除。
router.delete('/:id', authenticated(async (req, res, userId) => {
  const { id } = req.params
  const result = await prisma.knowledgeFolder.deleteMany({ where: { id, userId } })
  if (!result.count) {
    res.status(404).json({ success: false, error: '文件夹不存在或无权操作' })
    return
  }
  res.json({ success: true })
}))

router.get('/:id/items', authenticated(async (req, res, userId) => {
  const { id } = req.params
  const folder = await prisma.knowledgeFolder.findUnique({ where: { id, userId }, select: { id: true } })
  if (!folder) {
    res.status(404).json({ success: false, error: '文件夹不存在或无权操作' })
    return
  }
  const items = await prisma.knowledgeItem.findMany({
    where: { userId, folderId: id },
    orderBy: { savedAt: 'desc' },
    select: { id: true, sourceQuery: true, entityName: true, entityType: true, cardType: true, cardPayload: true, sourcesJson: true, savedAt: true },
  })
  res.json({ success: true, items: items.map(({ sourcesJson, ...item }) => ({ ...item, sources: JSON.parse(sourcesJson), cardPayload: JSON.parse(item.cardPayload) })) })
}))

router.post('/:id/generate-graph', authenticated(async (req, res, userId) => {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  res.once('close', cancel)
  try {
    const graph = await generateFolderGraph(userId, req.params.id, controller.signal)
    if (!graph) {
      res.status(404).json({ success: false, error: '文件夹不存在或无权操作' })
      return
    }
    res.json({ success: true, graph })
  } catch (error) {
    if (!controller.signal.aborted) throw error
  } finally {
    res.off('close', cancel)
  }
}))

router.get('/:id/graph', authenticated(async (req, res, userId) => {
  const graph = await getFolderGraph(userId, req.params.id)
  res.json({ success: true, graph })
}))

export default router
