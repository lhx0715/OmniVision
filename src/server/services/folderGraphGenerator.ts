import { prisma, uuid } from '../db.js'
import { extractCardGraphToMemory, type CardContext } from './graphExtractor.js'
import { cardSchemas, cardTypes } from './cardSchemas.js'
import type { CardType, CardData } from '@shared/types.js'

/**
 * 文件夹级知识图谱 — 节点 / 边 / 快照结构
 *
 * 与全局 Entity/Relation 表解耦：folder 图谱是"基于该文件夹内全部卡片抽取后聚合的快照"，
 * 存储在 knowledge_graphs 表的 JSON 字段中，可独立重生（覆盖式 upsert）。
 */

export interface FolderGraphNode {
  id: string
  label: string
  entityType: string | null
  sourceQuery: string | null
  degree: number
  isRoot: boolean
  cardIds: string[]
}

export interface FolderGraphEdge {
  id: string
  source: string
  target: string
  label: string
  sourceCardType: string | null
  sourceQuery: string | null
  cardIds: string[]
}

export interface FolderGraphSnapshot {
  id: string
  folderId: string
  nodes: FolderGraphNode[]
  edges: FolderGraphEdge[]
  nodeCount: number
  edgeCount: number
  sourceCardIds: string[]
  version: number
  generatedAt: string
}

const PARALLEL_CARDS = 2
const MODEL_BUDGET_MS = 25_000

// 旧档案可能不符合当前卡片格式。保留主节点，避免单条异常数据使整张图谱无法打开。
function parsePayload(type: CardType, raw: string): CardData | null {
  if (!cardTypes.includes(type)) return null
  try {
    return cardSchemas[type].parse(JSON.parse(raw)) as CardData
  } catch {
    return null
  }
}

/** 仅在指定用户拥有文件夹时生成图谱。 */
export async function generateFolderGraph(
  userId: string,
  folderId: string,
  signal?: AbortSignal,
  withModel = true,
): Promise<FolderGraphSnapshot | null> {
  const folder = await prisma.knowledgeFolder.findUnique({ where: { id: folderId, userId }, select: { id: true } })
  if (!folder) return null

  const items = await prisma.knowledgeItem.findMany({
    where: { userId, folderId },
    orderBy: { savedAt: 'asc' },
  })

  // 内存聚合
  const nodeMap = new Map<string, FolderGraphNode>() // key = label
  const edgeMap = new Map<string, FolderGraphEdge>()
  const sourceCardIds = items.map(item => item.id)

  const ensureNode = (label: string, entityType: string | null, sourceQuery: string | null, cardId: string, isRoot: boolean): FolderGraphNode => {
    const trimmed = label.trim()
    const existing = nodeMap.get(trimmed)
    if (existing) {
      if (cardId && !existing.cardIds.includes(cardId)) existing.cardIds.push(cardId)
      if (isRoot) existing.isRoot = true
      if (entityType && !existing.entityType) existing.entityType = entityType
      return existing
    }
    const node: FolderGraphNode = {
      id: uuid(),
      label: trimmed,
      entityType,
      sourceQuery,
      degree: 0,
      isRoot,
      cardIds: cardId ? [cardId] : [],
    }
    nodeMap.set(trimmed, node)
    return node
  }

  // 在总时限内补充语义关系，每次至多两个模型调用。超时后使用卡片自带关系。
  const budget = AbortSignal.timeout(MODEL_BUDGET_MS)
  const modelSignal = !withModel ? AbortSignal.abort() : signal ? AbortSignal.any([signal, budget]) : budget
  const byContent = new Map<string, ReturnType<typeof extractCardGraphToMemory>>()
  const extract = (item: typeof items[number]) => {
    const cardType = item.cardType as CardType
    const cardPayload = parsePayload(cardType, item.cardPayload)
    if (!cardPayload) return { nodes: [], edges: [] }
    const card: CardContext = {
      sourceQuery: item.sourceQuery,
      entityName: item.entityName,
      entityType: item.entityType as CardContext['entityType'],
      cardType,
      cardPayload,
    }
    const key = JSON.stringify(card)
    let result = byContent.get(key)
    if (!result) {
      result = extractCardGraphToMemory(card, modelSignal)
      byContent.set(key, result)
    }
    return result
  }

  for (let start = 0; start < items.length; start += PARALLEL_CARDS) {
    signal?.throwIfAborted()
    const batch = items.slice(start, start + PARALLEL_CARDS)
    const graphs = await Promise.all(batch.map(extract))
    for (const [index, item] of batch.entries()) {
      const { nodes: memNodes, edges: memEdges } = graphs[index]
      ensureNode(item.entityName, item.entityType ?? 'ITEM', item.sourceQuery, item.id, true)
      for (const n of memNodes) ensureNode(n.label, n.entityType, n.sourceQuery, item.id, n.isMain)

      for (const edge of memEdges) {
        const source = nodeMap.get(edge.from)
        const target = nodeMap.get(edge.to)
        if (!source || !target) continue

        const key = JSON.stringify([source.id, target.id, edge.relation])
        const existing = edgeMap.get(key)
        if (existing) {
          if (!existing.cardIds.includes(item.id)) existing.cardIds.push(item.id)
          continue
        }
        source.degree++
        target.degree++
        edgeMap.set(key, {
          id: uuid(),
          source: source.id,
          target: target.id,
          label: edge.relation,
          sourceCardType: edge.sourceCardType,
          sourceQuery: edge.sourceQuery,
          cardIds: [item.id],
        })
      }
    }
  }

  signal?.throwIfAborted()
  const nodes = [...nodeMap.values()]
  const edges = [...edgeMap.values()]
  const snapshot = {
    nodesJson: JSON.stringify(nodes),
    edgesJson: JSON.stringify(edges),
    nodeCount: nodes.length,
    edgeCount: edges.length,
    sourceCardIds: JSON.stringify(sourceCardIds),
  }
  const graph = await prisma.knowledgeGraph.upsert({
    where: { folderId },
    create: { id: uuid(), userId, folderId, ...snapshot },
    update: { ...snapshot, version: { increment: 1 }, generatedAt: new Date() },
    select: { id: true, version: true, generatedAt: true },
  })

  return {
    id: graph.id,
    folderId,
    nodes,
    edges,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    sourceCardIds,
    version: graph.version,
    generatedAt: graph.generatedAt.toISOString(),
  }
}

/**
 * 读取文件夹图谱快照
 */
export async function getFolderGraph(
  userId: string,
  folderId: string,
): Promise<FolderGraphSnapshot | null> {
  const graph = await prisma.knowledgeGraph.findUnique({ where: { folderId, userId } })
  if (!graph) return null
  // 已生成过的文件夹图谱按需更新。单纯查看图谱不会额外调用计费模型。
  const saved = new Set<string>(JSON.parse(graph.sourceCardIds))
  const cards = await prisma.knowledgeItem.findMany({where:{folderId,userId},select:{id:true}})
  if (cards.length !== saved.size || cards.some(card=>!saved.has(card.id))) {
    return generateFolderGraph(userId,folderId,undefined,false)
  }
  return {
    id: graph.id,
    folderId,
    nodes: JSON.parse(graph.nodesJson),
    edges: JSON.parse(graph.edgesJson),
    nodeCount: graph.nodeCount,
    edgeCount: graph.edgeCount,
    sourceCardIds: JSON.parse(graph.sourceCardIds),
    version: graph.version,
    generatedAt: graph.generatedAt.toISOString(),
  }
}
