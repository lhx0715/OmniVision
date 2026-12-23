import { createParser } from 'eventsource-parser';

interface StreamEvent {
  type?: string;
  error?: boolean | string;
  message?: string;
  done?: boolean;
}

export function streamError(error: unknown): string {
  if (error instanceof TypeError) return '网络连接失败，请检查网络或服务是否正常运行';
  return error instanceof Error ? error.message : '请求失败，请稍后再试';
}

function parseEvent(data: string): StreamEvent {
  let event: StreamEvent;
  try {
    event = JSON.parse(data);
  } catch {
    throw new Error('返回的数据格式异常，请重试');
  }
  if (!event || typeof event !== 'object' || Array.isArray(event)) {
    throw new Error('返回的数据格式异常，请重试');
  }
  if (event.type === 'error' || event.error) {
    throw new Error(typeof event.error === 'string' ? event.error : event.message || '请求失败，请重试');
  }
  return event;
}

/**
 * POST 流式响应共用一个解码器。收到 done 或回调明确终止（澄清、拦截）才算成功。
 * 每路请求有独立超时，只有数据事件会延长等待时间，心跳注释不会。
 */
export async function postSse<T extends StreamEvent>(
  url: string,
  payload: unknown,
  signal: AbortSignal,
  onEvent: (event: T) => boolean | void,
  timeoutMs = 60_000,
  requestFetch: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<void> {
  signal.throwIfAborted();
  const request = new AbortController();
  const cancel = () => request.abort(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const resetTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => request.abort(new Error('等待响应超时，请稍后重试')), timeoutMs);
  };
  resetTimer();

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const closeReader = () => { void reader?.cancel().catch(() => undefined); };

  try {
    const response = await requestFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(payload),
      signal: request.signal,
    });
    request.signal.throwIfAborted();
    const contentType = response.headers.get('content-type')?.toLowerCase();
    if (!response.ok || !response.body || !contentType?.startsWith('text/event-stream')) {
      const message = contentType?.includes('application/json')
        ? (await response.json().catch(() => null))?.error
        : null;
      if (typeof message === 'string' && message) throw new Error(message);
      if (!response.ok) throw new Error(`请求失败（HTTP ${response.status}），请稍后重试`);
      throw new Error('服务未返回数据流，请检查 API 配置');
    }

    reader = response.body.getReader();
    request.signal.addEventListener('abort', closeReader, { once: true });
    const decoder = new TextDecoder();
    let finished = false;
    const parser = createParser({
      maxBufferSize: 1_048_576,
      onError(error) {
        if (error.type === 'max-buffer-size-exceeded') throw new Error('返回的数据过大，请重试');
      },
      onEvent({ data }) {
        if (finished || request.signal.aborted || !data.trim()) return;
        const event = parseEvent(data) as T;
        resetTimer();
        finished = onEvent(event) === true || event.done === true || event.type === 'done';
      },
    });

    while (!finished) {
      const { value, done } = await reader.read();
      request.signal.throwIfAborted();
      if (done) {
        // 接受最后一个完整 JSON 事件后没有额外空行的情况。
        parser.feed(decoder.decode() + '\n\n');
        if (!finished) throw new Error('数据流提前中断，请重试');
        break;
      }
      parser.feed(decoder.decode(value, { stream: true }));
    }
  } catch (error) {
    request.signal.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
    request.signal.removeEventListener('abort', closeReader);
    closeReader();
    reader?.releaseLock();
  }
}

/** 展开、追问和对比摘要使用相同的增量文本协议。 */
export async function streamText(
  url: string,
  payload: unknown,
  signal: AbortSignal,
  onUpdate: (text: string) => void,
): Promise<void> {
  let text = '';
  await postSse<StreamEvent & { chunk?: string }>(url, payload, signal, (event) => {
    if (typeof event.chunk === 'string') {
      text += event.chunk;
      onUpdate(text);
    }
  });
  if (!text.trim()) throw new Error('未收到有效内容，请重试');
}
