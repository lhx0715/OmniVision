/** 保留调用方取消信号。超时覆盖响应正文的读取，避免服务端只返回响应头后挂起。 */
export function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 15000) {
  const timeout = AbortSignal.timeout(timeoutMs)
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  return fetch(url, { ...init, signal })
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')
}
