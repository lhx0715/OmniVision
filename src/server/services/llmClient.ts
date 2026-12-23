/**
 * LLM 调用客户端 + JSON 稳健解析（共享底层工具）
 *
 * 从 researchAgent.ts 抽取，供 queryPlanner / confidence / 未来模块复用，
 * 避免与 researchAgent 形成循环依赖。
 */
import { modelUnavailable, recordModelRejection } from './modelAvailability.js'
import { fetchWithTimeout, isAbortError } from './httpUtils.js'

export function modelConfig() {
  return {
    LLM_API_KEY: modelUnavailable() ? '' : process.env.LLM_API_KEY?.trim() || '',
    LLM_BASE_URL: process.env.LLM_BASE_URL?.trim().replace(/\/+$/, '') || 'https://api.openai.com/v1',
    LLM_MODEL: process.env.LLM_MODEL?.trim() || 'gpt-4o',
    LLM_ROUTER_MODEL: process.env.LLM_ROUTER_MODEL?.trim(),
  }
}

/** callLLM 默认超时：30s。DeepSeek 常规响应 3-15s，observeResults(maxTokens=1500) 偶尔接近 20s。 */
const DEFAULT_LLM_TIMEOUT_MS = 30000

/**
 * 调用 OpenAI 兼容 LLM 接口。
 * 失败抛错，由调用方 catch 兜底。
 *
 * @param options.timeoutMs 请求超时（默认 30s）。超时抛 Error('LLM 请求超时')，
 *   避免网络 stall / 限流不响应导致 Agent 循环永久挂起。
 */
export async function callLLM(
  systemPrompt: string,
  userPrompt: string,
  options: { temperature?: number; maxTokens?: number; jsonMode?: boolean; timeoutMs?: number; signal?: AbortSignal; router?: boolean } = {},
): Promise<string> {
  const { LLM_API_KEY, LLM_BASE_URL, LLM_MODEL, LLM_ROUTER_MODEL } = modelConfig()
  if (!LLM_API_KEY) throw new Error('LLM_API_KEY 未配置')

  const body: Record<string, unknown> = {
    model: (options.router && LLM_ROUTER_MODEL) || LLM_MODEL,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: options.temperature ?? 0.3,
  }
  if (options.maxTokens) body.max_tokens = options.maxTokens
  if (options.jsonMode) body.response_format = { type: 'json_object' }

  let res: Response
  try {
    res = await fetchWithTimeout(
      `${LLM_BASE_URL}/chat/completions`,
      {
        signal: options.signal,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${LLM_API_KEY}`,
        },
        body: JSON.stringify(body),
      },
      options.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS,
    )
  } catch (err) {
    options.signal?.throwIfAborted()
    if (isAbortError(err)) throw new Error('LLM 请求超时')
    throw err
  }

  if (!res.ok) {
    recordModelRejection(res.status)
    await res.body?.cancel()
    throw new Error(`LLM 请求失败: HTTP ${res.status}`)
  }

  const data = await res.json()
  const choice = data.choices?.[0]
  if (choice?.finish_reason && choice.finish_reason !== 'stop') throw new Error('模型输出不完整')
  const content = choice?.message?.content
  if (typeof content !== 'string' || !content.trim()) throw new Error('LLM 返回空内容')
  return content
}

/** 支持代码块和解释性前后缀。只接受完整 JSON，避免截断回退反复解析超长文本。 */
export function extractJSON(content: string): unknown {
  const text = content.trim()
  try {
    return JSON.parse(text)
  } catch {
    const start = text.indexOf('{')
    if (start >= 0) {
      let quoted = false
      let depth = 0
      for (let i = start; i < text.length; i++) {
        const char = text[i]
        if (quoted && char === '\\') {
          i++
          continue
        }
        if (char === '"') quoted = !quoted
        if (quoted) continue
        if (char === '{') depth++
        if (char === '}' && --depth === 0) return JSON.parse(text.slice(start, i + 1))
      }
    }
    throw new Error('无法解析模型输出')
  }
}
