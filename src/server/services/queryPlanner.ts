/** 按六个卡片维度规划检索词，模型只需提供一次计划。缺漏部分使用对应类型的模板。 */
import type { EntityType } from '@shared/types.js'
import type { Dimension } from './sources/types.js'
import { callLLM, extractJSON } from './llmClient.js'

/** 子查询计划项 */
export interface PlannedQuery {
  dimension: Dimension
  query: string
  lang: 'zh' | 'en'
}

/** 六维定义（顺序固定，与卡片展示顺序一致） */
export const ALL_DIMENSIONS: Dimension[] = [
  'verdict',
  'timeline',
  'achievements',
  'trends',
  'darkside',
  'gameplay',
]

const keywords: Record<EntityType, Record<Dimension, string>> = {
  HUMAN: {
    verdict: '人物 简介', timeline: '经历 时间线', achievements: '代表作 成绩',
    trends: '历年 数据', darkside: '争议 评价', gameplay: '合作 团队',
  },
  ITEM: {
    verdict: '介绍', timeline: '发展历程', achievements: '关键指标 统计',
    trends: '历年 趋势', darkside: '局限 风险', gameplay: '产业链 竞争对手',
  },
  EVENT: {
    verdict: '背景 起因', timeline: '大事记', achievements: '规模 数据',
    trends: '变化 统计', darkside: '影响 局限', gameplay: '参与方 立场',
  },
}

export function templatePlan(query: string, entityType: EntityType): PlannedQuery[] {
  return ALL_DIMENSIONS.map(dimension => ({
    dimension, query: `${query} ${keywords[entityType][dimension]}`, lang: 'zh',
  }))
}

const PLAN_SYSTEM_PROMPT = `你是查询规划器。把用户查询分解为 6 个维度的子查询，每个维度仅生成 1 个子查询。

## 维度定义
- verdict: 核心定性（是谁/是什么）
- timeline: 关键时间节点
- achievements: 量化成就/数据
- trends: 发展趋势/增长数据
- darkside: 争议/负面/风险
- gameplay: 利益相关方/博弈

## 规则
- 子查询要具体、聚焦，适合搜索引擎
- 每个维度仅生成 1 个子查询（控制 API 消耗）
- 语言选择策略：
  * EVENT 类型（事件）→ 用中文查询
  * HUMAN/ITEM 类型（人物/产品公司）→ 若实体有通用英文名则用英文查询（如「英伟达」→「Nvidia revenue」），否则用中文
- 英文查询优先使用实体英文名以获取更权威的国际信源

## 输出 JSON
{
  "plans": [
    { "dimension": "verdict", "query": "子查询", "lang": "zh" },
    ...
  ]
}`

/**
 * LLM 生成六维子查询计划。
 * 失败/超时 → 自动降级到 templatePlan。
 *
 * @param query 用户原始查询
 * @param entityType 实体类型
 * @param timeoutMs LLM 超时（默认 8s，避免阻塞 ReAct 主循环）
 */
export async function planQueries(
  query: string,
  entityType: EntityType,
  timeoutMs = 8000,
  signal?: AbortSignal,
): Promise<PlannedQuery[]> {
  try {
    const content = await callLLM(
      PLAN_SYSTEM_PROMPT,
      `查询: ${query}（类型: ${entityType}）`,
      { temperature: 0.3, maxTokens: 800, jsonMode: true, timeoutMs, signal },
    )

    const parsed = extractJSON(content) as {
      plans?: Array<{ dimension: string; query?: string; lang?: string }>
    }
    const rawPlans = Array.isArray(parsed.plans) ? parsed.plans : []

    const plans: PlannedQuery[] = []
    const seenDims = new Set<Dimension>() // 每维度仅取首个，避免 LLM 误返回多语言
    for (const p of rawPlans) {
      if (typeof p?.dimension !== 'string') continue
      if (!ALL_DIMENSIONS.includes(p.dimension as Dimension)) continue
      const dim = p.dimension as Dimension
      if (seenDims.has(dim)) continue // 每维度仅1子查询
      if (typeof p.query === 'string' && p.query.trim()) {
        seenDims.add(dim)
        plans.push({
          dimension: dim,
          query: p.query.trim().slice(0, 300),
          lang: p.lang === 'en' ? 'en' : 'zh',
        })
      }
    }

    // 兜底：LLM 返回不完整 → 用模板补齐缺失维度
    if (plans.length < 6) {
      const fallback = templatePlan(query, entityType)
      for (const fp of fallback) {
        if (!seenDims.has(fp.dimension)) {
          seenDims.add(fp.dimension)
          plans.push(fp)
        }
      }
    }

    return plans
  } catch (err) {
    signal?.throwIfAborted()
    console.warn(`[queryPlanner] LLM 规划失败，降级模板:`, (err as Error).message)
    return templatePlan(query, entityType)
  }
}
