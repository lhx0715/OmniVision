import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { postSse, streamText } from '../src/lib/postSse';
import { searchSession as session } from '../src/lib/searchSession';
import { clearResultSnapshots, getResultSnapshot, saveResultSnapshot, type ResultSnapshot } from '../src/lib/resultCache';
import { useOmniVisionStore as store } from '../src/store/omnivision';

const headers = { 'Content-Type': 'text/event-stream; charset=utf-8' };
const card = (title: string) => ({ cardType: 'verdict', payload: { title, subtitle: '', tags: [] } });
const done = { done: true, entityType: 'ITEM' };
const engine = { engine: 'live' };
const eventStream = (...events: unknown[]) =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers });
const neverEnds = () => new Response(new ReadableStream(), { headers });

afterEach(() => {
  session.abort();
  store.getState().reset();
  clearResultSnapshots();
});

test('拆分多字节字符、CRLF 和跨行 data，忽略心跳，接受末尾没有分隔符的完成事件', async (t) => {
  const data = ': heartbeat\r\ndata: {"chunk":\r\ndata: "关键词🔍"}\r\n\r\ndata: {"done":true}';
  const bytes = new TextEncoder().encode(data);
  const body = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  t.mock.method(globalThis, 'fetch', async () => new Response(body, { headers }));
  const values: string[] = [];
  await streamText('/api/ask', {}, new AbortController().signal, (s) => values.push(s));
  assert.deepEqual(values, ['关键词🔍']);
});

test('完成事件立即停止读取，忽略同一块后续数据', async (t) => {
  const response = eventStream({ chunk: '结果' }, done, { chunk: '不应出现' }, { error: '异常' });
  t.mock.method(globalThis, 'fetch', async () => response);
  const values: string[] = [];
  await streamText('/api/expand', {}, new AbortController().signal, (s) => values.push(s));
  assert.deepEqual(values, ['结果']);
});

test('只有心跳时按单路超时并释放响应流', async (t) => {
  let timer: ReturnType<typeof setInterval>;
  let closed = false;
  const body = new ReadableStream({
    start(controller) {
      timer = setInterval(() => controller.enqueue(new TextEncoder().encode(': keepalive\n\n')), 2);
    },
    cancel() { clearInterval(timer); closed = true; },
  });
  t.after(() => clearInterval(timer));
  t.mock.method(globalThis, 'fetch', async () => new Response(body, { headers }));
  await assert.rejects(postSse('/api/search', {}, new AbortController().signal, () => {}, 20), /超时/);
  assert.equal(closed, true);
});

test('截断、损坏、空结果和非 SSE 响应均显示错误且不归档', async (t) => {
  const cases: [Response, RegExp][] = [
    [eventStream(engine, card('半成品')), /提前中断/],
    [new Response('data: {"abc"\n\n', { headers }), /格式异常/],
    [eventStream(done), /未获取到卡片/],
    [new Response('<!doctype html>'), /检查 API/],
    [Response.json({ error: '查询过长' }, { status: 400 }), /查询过长/],
    [eventStream({ error: true, message: '本地示例中没有该主题' }), /没有该主题/],
  ];
  let next: Response;
  t.mock.method(globalThis, 'fetch', async () => next);
  for (const [response, error] of cases) {
    next = response;
    await session.start('关键词');
    const state = store.getState();
    assert.equal(state.phase, 'idle');
    assert.match(state.error!, error);
    assert.deepEqual(state.cards, {});
    assert.deepEqual(state.history, []);
    assert.deepEqual(state.streamingCards, []);
    assert.equal(state.query, '关键词');
  }
});

test('连续换词时，第一轮迟到的响应和清理不能影响第二轮的取消或第三轮的结果', async (t) => {
  const signals: AbortSignal[] = [];
  let release: (response: Response) => void;
  const firstResponse = new Promise<Response>((resolve) => { release = resolve; });
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => {
    signals.push(init.signal!);
    if (signals.length === 1) return firstResponse;
    if (signals.length === 2) return neverEnds();
    return eventStream(engine, card('第三轮'), done);
  });
  const first = session.start('第一轮');
  const second = session.start('第二轮');
  release!(eventStream({ blocked: true }));
  await first;
  assert.equal(store.getState().phase, 'searching');
  assert.equal(signals[0].aborted, true);
  const third = session.start('第三轮');
  await Promise.all([second, third]);
  assert.equal(signals[1].aborted, true);
  assert.equal(store.getState().phase, 'results');
  assert.deepEqual(store.getState().cards.verdict, card('第三轮').payload);
  assert.deepEqual(store.getState().history.map((e) => [e.query, e.entityType]), [['第三轮', 'ITEM']]);
});

test('取消搜索保留输入，清空进度，后续可继续澄清并以指定类型刷新', async (t) => {
  const requests: unknown[] = [];
  const option = { label: '苹果公司', entityType: 'ITEM', description: '科技公司' };
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    if (requests.length === 1) return neverEnds();
    if (requests.length === 2) return eventStream({ needsClarify: true, options: [option] });
    return eventStream(engine, card('苹果公司'), done);
  });
  const first = session.start('取消前');
  session.abort();
  await first;
  assert.equal(store.getState().phase, 'idle');
  assert.equal(store.getState().query, '取消前');
  assert.deepEqual(store.getState().streamingCards, []);
  await session.start('苹果');
  assert.equal(store.getState().phase, 'clarifying');
  assert.deepEqual(store.getState().clarifyOptions, [option]);
  await session.start('苹果公司', 'ITEM', true);
  assert.deepEqual(requests[2], { query: '苹果公司', entityType: 'ITEM', refresh: true });
  assert.equal(store.getState().history.length, 1);
  assert.deepEqual(store.getState().clarifyOptions, []);
});

test('独立接收 A、B 数据，保留过期标识和较早的时间，合并摘要', async (t) => {
  let summaryPayload;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (url === '/api/compare') {
      summaryPayload = body;
      return eventStream({ chunk: '甲乙' }, { chunk: '对比' }, done);
    }
    const a = body.query === '甲方';
    return eventStream(engine, { images: [body.query] }, { sources: [{ title: body.query, url: 'https://example.org' }] },
      card(body.query), { ...done, cached: true, stale: !a, generatedAt: a ? 2000 : 1000 });
  });
  store.getState().setQuery('甲方 对比 乙方');
  await session.startCompare('甲方', '乙方');
  const state = store.getState();
  assert.equal(state.phase, 'results');
  assert.equal(state.cacheStatus, 'stale');
  assert.equal(state.generatedAt, 1000);
  assert.deepEqual(state.images, ['甲方']);
  assert.equal(state.sources[0].title, '甲方');
  assert.equal(state.sourcesB[0].title, '乙方');
  assert.equal(state.compareSummary, '甲乙对比');
  assert.equal(state.compareSummaryLoading, false);
  assert.equal(state.history[0].query, '甲方 对比 乙方');
  assert.equal(state.history[0].entityType, null);
  assert.deepEqual(summaryPayload, {
    queryA: '甲方', cardsA: { verdict: card('甲方').payload },
    queryB: '乙方', cardsB: { verdict: card('乙方').payload },
  });
});

test('一侧被拦截、需要澄清或报错会停止另一侧，跳过对比摘要', async (t) => {
  const signals: AbortSignal[] = [];
  let event: unknown = { blocked: true, reason: '不可用' };
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit) => {
    signals.push(init.signal!);
    return signals.length % 2 ? neverEnds() : eventStream(event);
  });
  await session.startCompare('甲方', '乙方');
  assert.equal(store.getState().phase, 'blocked');
  assert.equal(store.getState().blockInfo?.query, '乙方');
  assert.equal(store.getState().blockInfo?.compareSide, 'B');
  event = { needsClarify: true };
  await session.startCompare('丙方', '丁方');
  assert.equal(store.getState().phase, 'idle');
  assert.match(store.getState().error!, /丁方.*具体/);
  event = { error: '搜索失败' };
  await session.startCompare('戊方', '己方');
  assert.match(store.getState().error!, /己方.*搜索失败/);
  assert.equal(signals.length, 6);
  for (const index of [0, 2, 4]) assert.equal(signals[index].aborted, true);
});

test('摘要中断时两侧卡片仍可阅读，加载状态复位', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    url === '/api/compare' ? eventStream({ chunk: '未完成' }) : eventStream(engine, card('卡片'), done));
  await session.startCompare('甲方', '乙方');
  const state = store.getState();
  assert.equal(state.phase, 'results');
  assert.equal(state.compareSummaryLoading, false);
  assert.equal(state.compareSummary, '');
  assert.ok(state.cards.verdict && state.cardsB.verdict);
  assert.match(state.error!, /摘要未生成.*提前中断/);
});

test('恢复快照取消未完成的请求，保留来源和过期标识，按主题清除所有类型', async (t) => {
  const snapshot: Omit<ResultSnapshot, 'savedAt'> = {
    query: '旧主题', entityType: 'ITEM', engineMode: 'live', generatedAt: Date.now(),
    cards: { verdict: card('旧主题').payload }, sources: [], images: [], sourceStats: null,
  };
  saveResultSnapshot({ ...snapshot, cacheStatus: 'stale' });
  saveResultSnapshot({ ...snapshot, entityType: 'HUMAN' });
  saveResultSnapshot({ ...snapshot, query: '其他主题' });
  t.mock.method(globalThis, 'fetch', async () => neverEnds());
  const pending = session.startCompare('甲方', '乙方');
  store.getState().restoreSnapshot(getResultSnapshot('旧主题', 'ITEM')!);
  await pending;
  assert.equal(store.getState().phase, 'results');
  assert.equal(store.getState().compareMode, false);
  assert.equal(store.getState().cacheStatus, 'stale');
  assert.equal(store.getState().generatedAt, snapshot.generatedAt);
  store.getState().restoreSnapshot(getResultSnapshot('旧主题', 'HUMAN')!);
  assert.equal(store.getState().cacheStatus, 'snapshot');
  clearResultSnapshots('旧主题');
  assert.equal(getResultSnapshot('旧主题', 'ITEM'), null);
  assert.equal(getResultSnapshot('旧主题', 'HUMAN'), null);
  assert.ok(getResultSnapshot('其他主题', 'ITEM'));
  clearResultSnapshots();
  assert.equal(getResultSnapshot('其他主题', 'ITEM'), null);
});

test('从生成中摘要切换到新主题时，迟到的文本不会覆盖新结果', async (t) => {
  let release: (response: Response) => void;
  const oldSummary = new Promise<Response>((resolve) => { release = resolve; });
  let started: () => void;
  const summaryStarted = new Promise<void>((resolve) => { started = resolve; });
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url === '/api/compare') {
      started!();
      return oldSummary;
    }
    return eventStream(engine, card(JSON.parse(String(init.body)).query), done);
  });
  const first = session.startCompare('甲方', '乙方');
  await summaryStarted;
  assert.equal(store.getState().compareSummaryLoading, true);
  await session.start('新主题');
  release!(eventStream({ chunk: '旧摘要' }, done));
  await first;
  assert.equal(store.getState().query, '新主题');
  assert.equal(store.getState().compareSummary, '');
  assert.equal(store.getState().compareSummaryLoading, false);
  assert.deepEqual(store.getState().cards.verdict, card('新主题').payload);
  assert.deepEqual(store.getState().history.map((entry) => entry.query), ['新主题']);
});

test('快照按最近使用顺序淘汰，标记过期内容并在 24 小时后清除', (t) => {
  let now = Date.now();
  const day = 86_400_000;
  t.mock.method(Date, 'now', () => now);
  const save = (query: string) => saveResultSnapshot({
    query, entityType: 'ITEM', engineMode: 'live', generatedAt: now - day + 1000,
    cards: { verdict: card(query).payload }, sources: [], images: [], sourceStats: null,
  });
  for (let i = 0; i < 20; i++) save(String(i));
  assert.ok(getResultSnapshot('0', 'ITEM'));
  save('20');
  assert.equal(getResultSnapshot('1', 'ITEM'), null);
  now += 1000;
  assert.equal(getResultSnapshot('0', 'ITEM')?.cacheStatus, 'stale');
  now += day;
  assert.equal(getResultSnapshot('0', 'ITEM'), null);
});
