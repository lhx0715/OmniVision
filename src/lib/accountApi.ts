import { authFetch } from '@/store/auth';

/** 统一处理个人知识库的非流式请求，保留后端的可读错误消息。 */
export async function accountJson<T>(
  url: string,
  init: RequestInit = {},
  timeout = 25_000,
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  init.signal?.throwIfAborted();
  init.signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, timeout);
  try {
    const res = await authFetch(url, { ...init, signal: controller.signal });
    const data = await res.json().catch(() => null);
    controller.signal.throwIfAborted();
    if (!res.ok || !data?.success) {
      if (typeof data?.error === 'string') throw new Error(data.error);
      throw new Error(res.ok ? '无法识别服务响应，请重试' : `请求失败（HTTP ${res.status}）`);
    }
    return data;
  } catch (error) {
    init.signal?.throwIfAborted();
    if (controller.signal.aborted) throw new Error('请求超时，请刷新后重试');
    if (error instanceof TypeError) throw new Error('无法连接服务，请检查网络后重试');
    throw error;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', cancel);
  }
}

export function accountError(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请稍后重试';
}
