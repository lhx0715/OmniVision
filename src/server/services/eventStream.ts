import type { Response } from 'express'
import { z } from 'zod'

export const querySchema = z.string().trim().min(1, '请输入查询内容').max(200, '查询内容不能超过 200 个字符')
export const entitySchema = z.enum(['HUMAN', 'EVENT', 'ITEM'])

export type Emit = (data: Record<string, unknown>) => void

/** 从第一次异步操作开始监听断连。无论在哪个阶段退出，都回收心跳和上游请求。 */
export async function withEventStream(
  res: Response,
  run: (emit: Emit, signal: AbortSignal) => Promise<void>,
): Promise<void> {
  const controller = new AbortController()
  const { signal } = controller
  const close = () => controller.abort()
  const writable = () => !signal.aborted && !res.destroyed && !res.writableEnded
  if (!writable()) return
  res.once('close', close)
  const emit: Emit = data => {
    if (writable()) res.write(`data: ${JSON.stringify(data)}\n\n`)
  }
  const heartbeat = setInterval(() => {
    if (writable()) res.write(': keepalive\n\n')
  }, 10000)
  try {
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders()
    await run(emit, signal)
  } catch {
    // 不将上游原始错误正文、模型凭据或数据库连接配置发送到客户端。
    emit({ error: true, message: '服务暂时不可用，请稍后重试。' })
  } finally {
    clearInterval(heartbeat)
    res.off('close', close)
    if (writable()) res.end()
    close()
  }
}
