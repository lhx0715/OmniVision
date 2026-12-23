import { z } from 'zod'
import { prisma, uuid } from '../db.js'
import { callLLM, extractJSON, modelConfig } from './llmClient.js'
import type { EntityType, CardType, CardData, GameplayCardData, DarksideCardData, TimelineCardData } from '@shared/types.js'

export interface CardContext {
  sourceQuery: string
  entityName: string
  entityType: EntityType | null
  cardType: CardType
  cardPayload: CardData
}

interface RawRelation {
  from: string
  to: string
  relation: string
  fromType: string | null
  toType: string | null
}

function normalizeType(t?: string): string | null {
  if (typeof t !== 'string' || !t) return null
  const u = t.toUpperCase()
  if (u === 'HUMAN' || u === 'EVENT' || u === 'ITEM') return u
  if (t.includes('人')) return 'HUMAN'
  if (t.includes('事') || t.includes('事件')) return 'EVENT'
  if (t.includes('物') || t.includes('东西') || t.includes('产品')) return 'ITEM'
  return null
}

const RELATION_EXTRACT_PROMPT = `你是知识图谱关系抽取器。从情报卡片中提取实体间的语义关系三元组。

## 关系类型（按实体组合）
- 人-人：家庭 / 婚姻 / 师徒 / 合作 / 竞争 / 对立 / 利益绑定 / 投资 / 监管
- 人-事：创立 / 参与 / 引发 / 主导 / 影响 / 投身
- 事-事：导致 / 衍生 / 关联 / 背景因果
- 人/事-物：发明 / 持有 / 代表作

## 规则
- 仅提取卡片内容明确体现的关系，不臆造、不补全常识
- from / to 必须是卡片中出现的实体名（通常包含主实体）
- fromType / toType ∈ HUMAN / EVENT / ITEM

## 输出
严格输出 JSON，不输出任何其他文字：
{"relations":[{"from":"实体名","to":"实体名","relation":"关系","fromType":"HUMAN","toType":"EVENT"}]}
无关系时返回 {"relations":[]}`

function buildRelationPrompt(card: CardContext): string {
  const { entityName, entityType, cardType, cardPayload } = card
  const payloadStr = JSON.stringify(cardPayload)
  return `主实体：${entityName}（类型：${entityType ?? '未知'}）
卡片类型：${cardType}
卡片内容：
${payloadStr}`
}

const relationSchema = z.object({
  from: z.string().trim().min(1).max(255),
  to: z.string().trim().min(1).max(255),
  relation: z.string().trim().min(1).max(100),
  fromType: z.string().nullish(),
  toType: z.string().nullish(),
})

async function extractRelationsViaLLM(card: CardContext, signal?: AbortSignal): Promise<RawRelation[]> {
  if (card.cardType === 'gameplay' || signal?.aborted || !modelConfig().LLM_API_KEY) return []
  try {
    const content = await callLLM(RELATION_EXTRACT_PROMPT, buildRelationPrompt(card), {
      router: true,
      jsonMode: true,
      temperature: 0,
      maxTokens: 1200,
      timeoutMs: 8_000,
      signal,
    })
    const { relations } = z.object({ relations: z.array(z.unknown()) }).parse(extractJSON(content))
    const evidence = card.entityName + '\n' + JSON.stringify(card.cardPayload)
    return relations.slice(0, 20).flatMap(entry => {
      const parsed = relationSchema.safeParse(entry)
      if (!parsed.success) return []
      const { from, to, relation, fromType, toType } = parsed.data
      if (from === to || !evidence.includes(from) || !evidence.includes(to)) return []
      return [{ from, to, relation, fromType: normalizeType(fromType), toType: normalizeType(toType) }]
    })
  } catch {
    if (!signal?.aborted) console.warn('[graph] 语义抽取不可用，保留卡片已有关系')
    return []
  }
}

/**
 * 内存节点 / 边结构 — 不写库，供 folder 级图谱聚合复用
 */
export interface MemoryNode {
  label: string
  entityType: string | null
  sourceQuery: string | null
  isMain: boolean
}

export interface MemoryEdge {
  from: string
  to: string
  relation: string
  sourceCardType: string | null
  sourceQuery: string | null
}

// 优先读取卡片自带的结构化关系，模型只做补充。模型超时仍保留可直接读取的节点和边。
export async function extractCardGraphToMemory(
  card: CardContext,
  signal?: AbortSignal,
): Promise<{ nodes: MemoryNode[]; edges: MemoryEdge[] }> {
  const { sourceQuery, entityName, entityType, cardType, cardPayload } = card
  const mainLabel = entityName.trim()
  const nodes = new Map<string, MemoryNode>()
  const edges: MemoryEdge[] = []

  // 辅助：添加节点（按 label 去重）
  const addNode = (label: string, et: string | null, isMain: boolean) => {
    const trimmed = label.trim()
    if (!trimmed) return
    if (nodes.has(trimmed)) return
    nodes.set(trimmed, { label: trimmed, entityType: et, sourceQuery, isMain })
  }

  // 辅助：添加边
  const addEdge = (from: string, to: string, relation: string, sourceCardType: string) => {
    const f = from.trim()
    const t = to.trim()
    if (!f || !t || !relation.trim() || f === t) return
    edges.push({ from: f, to: t, relation: relation.trim(), sourceCardType, sourceQuery })
  }

  // 主实体
  addNode(mainLabel, entityType ?? null, true)

  switch (cardType) {
    case 'verdict':
      break

    case 'timeline': {
      const payload = cardPayload as TimelineCardData
      if (!payload.events) break
      for (const event of payload.events) {
        const eventTitle = event.title?.trim()
        if (eventTitle && eventTitle !== mainLabel) {
          addNode(eventTitle, 'EVENT', false)
          addEdge(mainLabel, eventTitle, `时序·${event.year || '未知'}`, 'timeline')
        }
      }
      break
    }

    case 'gameplay': {
      const payload = cardPayload as GameplayCardData
      if (!payload.stakeholders) break
      for (const s of payload.stakeholders) {
        const name = s.name?.trim()
        if (!name || name === mainLabel) continue
        addNode(name, null, false)
      }
      if (payload.relations) {
        for (const rel of payload.relations) {
          const fromName = rel.from?.trim()
          const toName = rel.to?.trim()
          const relType = rel.relation?.trim()
          if (!fromName || !toName || !relType) continue
          addNode(fromName, null, false)
          addNode(toName, null, false)
          addEdge(fromName, toName, relType, 'gameplay')
        }
      }
      // 主实体与每个 stakeholder 的"关联"边
      for (const s of payload.stakeholders) {
        const name = s.name?.trim()
        if (!name || name === mainLabel) continue
        addEdge(mainLabel, name, '关联', 'gameplay')
      }
      break
    }

    case 'darkside': {
      const payload = cardPayload as DarksideCardData
      if (!payload.controversies) break
      for (const c of payload.controversies) {
        const title = c.title?.trim()
        if (!title) continue
        addNode(title, 'EVENT', false)
        addEdge(mainLabel, title, '争议', 'darkside')
      }
      break
    }

    case 'achievements':
    case 'trends':
      break
  }

  // LLM 语义抽取
  const llmRelations = await extractRelationsViaLLM(card, signal)
  for (const r of llmRelations) {
    addNode(r.from, r.fromType, false)
    addNode(r.to, r.toType, false)
    addEdge(r.from, r.to, r.relation, 'llm')
  }
  return { nodes: [...nodes.values()], edges }
}

export async function extractGraphFromCard(userId: string, cardId:string, card: CardContext): Promise<void> {
  const { nodes, edges } = await extractCardGraphToMemory(card)
  if (!nodes.length) return

  // 模型响应完成后再开启短事务。批量写入并复用已有实体，避免按节点逐一查询。
  await prisma.$transaction(async tx => {
    // 串行处理同一用户的写入，避免异步抽取在删除收藏后又生成节点。
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`
    if (!await tx.knowledgeItem.findFirst({ where:{id:cardId,userId}, select:{id:true} })) return
    await tx.entity.createMany({
      data: nodes.map(node => ({
        id: uuid(),
        userId,
        name: node.label,
        hasLegacy: false,
        entityType: node.entityType ?? 'ITEM',
        sourceQuery: node.sourceQuery,
      })),
      skipDuplicates: true,
    })
    await tx.entity.updateMany({
      where:{ userId, name:{in:nodes.map(n=>n.label)}, NOT:{cardIds:{has:cardId}} },
      data:{cardIds:{push:cardId}},
    })
    if (!edges.length) return

    const rows = await tx.entity.findMany({
      where: { userId, name: { in: nodes.map(node => node.label) } },
      select: { id: true, name: true },
    })
    const ids = new Map(rows.map(row => [row.name, row.id]))
    const relations = edges.flatMap(edge => {
      const fromEntityId = ids.get(edge.from)
      const toEntityId = ids.get(edge.to)
      if (!fromEntityId || !toEntityId) return []
      return [{
        id: uuid(), userId, fromEntityId, toEntityId, relationType: edge.relation, hasLegacy: false,
        sourceCardType: edge.sourceCardType, sourceQuery: edge.sourceQuery,
      }]
    })
    if (!relations.length) return
    await tx.relation.createMany({ data: relations, skipDuplicates: true })
    await tx.relation.updateMany({
      where:{ userId, NOT:{cardIds:{has:cardId}}, OR:relations.map(({fromEntityId,toEntityId,relationType}) =>
        ({fromEntityId,toEntityId,relationType})) },
      data:{cardIds:{push:cardId}},
    })
  })
}
