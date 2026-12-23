import { recordModelRejection } from './modelAvailability.js'
import { createParser } from 'eventsource-parser'
import { z } from 'zod'
import type { EntityType, IntelCard, IntelSource, SourceStats } from '@shared/types.js'
import { parseCards } from './cardSchemas.js'
import { fetchWithTimeout } from './httpUtils.js'
import { callLLM, extractJSON, modelConfig } from './llmClient.js'
import { runResearchAgent, type AgentProgressEvent } from './researchAgent.js'

export function hasLLM() {
  return Boolean(modelConfig().LLM_API_KEY)
}

/** OpenAI 兼容流式响应。网络分包可能切断 JSON 或中文字符，只有明确结束后才报告成功。 */
export async function streamWithLLM(
  prompt: string,
  systemPrompt: string,
  onChunk: (chunk: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const { LLM_API_KEY, LLM_BASE_URL, LLM_MODEL } = modelConfig()
  if (!LLM_API_KEY) throw new Error('未配置模型')
  const res = await fetchWithTimeout(`${LLM_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${LLM_API_KEY}`,
    },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt },
      ],
      temperature: 0.3,
      stream: true,
    }),
    signal,
  }, 55000)

  if (!res.ok || !res.body) {
    recordModelRejection(res.status)
    await res.body?.cancel()
    throw new Error(`模型请求失败 HTTP ${res.status}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let finished = false
  const parser = createParser({
    maxBufferSize: 1_048_576,
    onEvent({ data }) {
      if (finished) return
      if (data.trim() === '[DONE]') {
        finished = true
        return
      }
      const parsed = JSON.parse(data)
      if (parsed.error) throw new Error('模型返回错误')
      const choice = parsed.choices?.[0]
      const chunk = choice?.delta?.content
      if (typeof chunk === 'string' && chunk) {
        text += chunk
        onChunk(chunk)
      }
      if (choice?.finish_reason === 'stop') finished = true
      else if (choice?.finish_reason) throw new Error('模型输出被截断')
    },
  })
  try {
    while (!finished) {
      const { done, value } = await reader.read()
      if (done) {
        parser.feed(decoder.decode() + '\n\n')
        break
      }
      parser.feed(decoder.decode(value, { stream: true }))
    }
    if (!finished || !text.trim()) throw new Error('模型未返回完整内容')
    return text
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export async function classifyIntentWithLLM(query: string, signal?: AbortSignal): Promise<EntityType | null> {
  const content = await callLLM(`你是意图分类器。判断用户查询的目标类型。
只输出以下之一：
- HUMAN（人物：真实的人、历史人物、企业家、政治家等）
- EVENT（事件/现象：历史事件、社会现象、危机、运动等）
- ITEM（产品/技术/物件：具体产品、技术、公司、货币、作品、书籍、影视、游戏等）
- AMBIGUOUS（一词多义、无法确定，需要用户澄清）

判断规则：
- 文学作品、书籍、影视、游戏（如水浒传、红楼梦、三体）归为 ITEM
- 只有真正一词多义（如"苹果"可指公司/水果/乔布斯）才用 AMBIGUOUS
- 不确定时优先选最可能的类型，而非 AMBIGUOUS

只输出大写标签，不输出任何其他文字。`, query, { temperature: 0, maxTokens: 10, router: true, timeoutMs: 8000, signal })
  const label = content.trim().toUpperCase()
  return label === 'HUMAN' || label === 'EVENT' || label === 'ITEM' ? label : null
}

const choice = z.object({
  label: z.string().trim().min(1).max(100),
  entityType: z.enum(['HUMAN', 'EVENT', 'ITEM']),
  description: z.string().max(500).default(''),
  searchQuery: z.string().trim().min(1).max(200).optional(),
})

export async function clarifyOptionsWithLLM(query: string, signal?: AbortSignal) {
  const content = await callLLM(`你是歧义识别与消歧助手。
分析用户查询，判断是否存在歧义（一词多义、指代不明等）。

输出严格 JSON 格式：
{
  "isAmbiguous": true/false,
  "options": [
    {
      "label": "选项名称（简洁明确）",
      "entityType": "HUMAN/EVENT/ITEM",
      "description": "一句话描述这个含义",
      "searchQuery": "实际搜索时使用的精确关键词"
    }
  ]
}

规则：
- 有歧义时 isAmbiguous=true，options 给 2-4 个最可能的含义
- 没有歧义时 isAmbiguous=false，options 为空数组
- entityType 只能是 HUMAN（人物）、EVENT（事件/现象）、ITEM（产品/技术/物件）之一
- searchQuery 非常重要：必须是适合搜索引擎的精确关键词，优先使用英文+中文组合，确保能搜到正确类型的内容和图片
- 例如：苹果公司 → "Apple Inc. 苹果公司 iPhone"，乔布斯 → "Steve Jobs 史蒂夫·乔布斯"
- 不要输出任何额外文字，只输出 JSON`, query, { temperature: 0.3, maxTokens: 400, jsonMode: true, router: true, timeoutMs: 8000, signal })
  const result = z.object({ isAmbiguous: z.boolean(), options: z.array(choice).max(4) }).parse(extractJSON(content))
  return {
    isAmbiguous: result.isAmbiguous,
    options: result.options.map(option => ({
      label: option.label, entityType: option.entityType, description: option.description,
      searchQuery: option.searchQuery ?? option.label,
    })),
  }
}

/** 只从研究流程筛选出的资料生成结果。失败交由搜索端点使用已标注的缓存兜底。 */
export async function generateIntelCardsWithAgent(
  query: string,
  entityType: EntityType,
  options: { includeDomains?: string[]; excludeDomains?: string[]; signal?: AbortSignal; refresh?: boolean },
  onProgress?: (event: AgentProgressEvent) => void,
): Promise<{ cards: IntelCard[]; sources: IntelSource[]; images: string[]; sourceStats: SourceStats }> {
  const { rawLLMOutput, sources, images, bySource, timeSpan } =
    await runResearchAgent(query, entityType, options, onProgress)
  const cards = parseCards(extractJSON(rawLLMOutput))
  const coveredDimensions = cards.map(card => card.cardType)
  return {
    cards,
    sources, images,
    sourceStats: { totalSources: sources.length, bySource, coveredDimensions, timeSpan },
  }
}
