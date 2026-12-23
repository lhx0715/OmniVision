import assert from 'node:assert/strict'
import { once } from 'node:events'
import { after, before, beforeEach, test, type TestContext } from 'node:test'
import { DEMO_TOPICS } from '../shared/demo.js'
import { cardSchemas, cardTypes, parseCards } from '../src/server/services/cardSchemas.js'
import { findDemo } from '../src/server/services/mockEngine.js'
import type { Server } from 'node:http'

// tsx --test 为每个文件启独立进程。显式屏蔽应用 .env，测试不连接外部服务。
const configuration = {
  DATABASE_URL: '', LLM_API_KEY: '', LLM_BASE_URL: 'https://model.example/v1/',
  LLM_MODEL: 'fixture', LLM_ROUTER_MODEL: '', GITHUB_TOKEN: '', REACT_MAX_STEPS: '2',
  SEARXNG_URL: '', EXA_API_KEY: '', SERPER_API_KEY: '', TAVILY_API_KEY: '',
}
Object.assign(process.env, configuration)
const client = fetch
let server: Server
let base: string
before(async () => {
  const { default: app } = await import('../src/server/app.js')
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  base = `http://127.0.0.1:${address.port}/api/`
})
beforeEach(() => { Object.assign(process.env, configuration) })
after(() => { server?.close() })

function send(route: string, body: unknown, signal = AbortSignal.timeout(4000)) {
  return client(base + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal,
  })
}

async function events(body: unknown, route = 'search') {
  const response = await send(route, body)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/)
  assert.match(response.headers.get('cache-control') ?? '', /no-store/)
  const rows = (await response.text()).trim().split('\n\n')
    .filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
  assert.equal(rows.filter(row => row.done || row.error || row.needsClarify || row.blocked).length, 1)
  return rows
}

function stubProviders(t: TestContext, handler: (url: URL, init: RequestInit) => Response | Promise<Response>) {
  return t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => handler(new URL(url), init))
}

const completion = (data: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] })
const responsePage = () => Response.json({
  query: { pages: [{ index: 1, title: '示例', extract: '示例于 2020 年成立' }] },
})
const validReport = {
  verdict: { title: '示例', tags: ['标签'] },
  timeline: { events: [{ year: 2020, title: '成立' }] },
}

test('六个示例均提供结构完整、可追溯的卡片，全程离线', async t => {
  process.env.LLM_API_KEY = '   '
  const outgoing = stubProviders(t, () => { throw new Error('unexpected network call') })
  for (const topic of DEMO_TOPICS) {
    const stream = await events({ query: ' ' + topic + ' ' })
    assert.equal(stream[0].engine, 'mock')
    const cards = stream.filter(event => event.cardType)
    assert.deepEqual(cards.map(card => card.cardType), cardTypes)
    for (const card of cards) assert.ok(cardSchemas[card.cardType].safeParse(card.payload).success, topic)
    const sources = stream.find(event => event.sources).sources
    assert.ok(sources.length >= 2)
    for (const { url } of sources) assert.equal(new URL(url).protocol, 'https:')
    assert.deepEqual(stream.at(-1), { done: true, cached: false, stale: false, entityType: findDemo(topic)?.entityType })
  }
  assert.equal(outgoing.mock.callCount(), 0)
})

test('演示模式按完整别名匹配，歧义有可用选项，未知词不会合成数据', async () => {
  const options = (await events({ query: '苹果' })).at(-1).options
  assert.equal(options.length, 2)
  for (const option of options) {
    assert.ok((await events({ query: option.searchQuery, entityType: option.entityType })).at(-1).done)
  }
  for (const query of ['Elon Musk', 'iPhone', '2008金融危机', 'BTC']) assert.ok(findDemo(query))
  for (const query of ['随便一个目标', '女足世界杯', '马斯克传记作者']) {
    const stream = await events({ query })
    assert.equal(stream.at(-1).code, 'DEMO_UNAVAILABLE')
    assert.equal(stream.some(event => event.cardType), false)
  }
  assert.equal((await events({ query: '马斯克', entityType: 'EVENT' })).at(-1).code, 'DEMO_UNAVAILABLE')
})

test('接口在开始数据流之前拒绝无效查询和卡片', async () => {
  for (const body of [{}, { query: {} }, { query: ' ' }, { query: '中'.repeat(201) },
    { query: 'iPhone', entityType: 'OTHER' }, { query: 'iPhone', refresh: 'true' }]) {
    assert.equal((await send('search', body)).status, 400)
  }
  assert.equal((await send('clarify', { query: '中'.repeat(201) })).status, 400)
  assert.equal((await send('compare', { queryA: 'A', queryB: 'B' })).status, 400)
  const body = { query: 'iPhone', entityType: 'ITEM', question: '哪个版本？' }
  assert.equal((await send('ask', { ...body, cardType: 'verdict', payload: [] })).status, 400)
  assert.equal((await send('expand', { ...body, cardType: 'timeline', payload: validReport.verdict })).status, 400)
  assert.equal((await send('ask', { ...body, cardType: 'verdict', payload: validReport.verdict })).status, 503)
})

test('本地对比提供具体结论，未调用模型', async () => {
  const stream = await events({ queryA: '马斯克', queryB: '乔布斯', cardsA: validReport, cardsB: validReport }, 'compare')
  assert.match(stream[0].chunk, /马斯克.*乔布斯/)
  assert.equal(stream.at(-1).done, true)
})

test('畸形模型输出不透传，也不把无效趋势数值补成零', () => {
  assert.throws(() => parseCards({ verdict: { title: {} } }))
  const cards = parseCards({
    ...validReport,
    darkside: { controversies: [] },
    trends: { trends: [{ label: '示例', points: [{ x: 'A', y: 'NaN' }, { x: 'B', y: 1 }] }] },
  })
  assert.deepEqual(cards.map(c => c.cardType), ['verdict', 'timeline'])
})

test('仅配置模型可以检索百科，缺少信源时明确终止', async t => {
  process.env.LLM_API_KEY = 'fixture'
  let found = true
  let summaryCalls = 0
  stubProviders(t, (url, init) => {
    if (url.hostname === 'model.example') {
      const body = JSON.parse(String(init.body))
      if (body.max_tokens === 80) return completion({ intent: 'C' })
      summaryCalls++
      return completion(validReport)
    }
    return found && url.hostname === 'zh.wikipedia.org' ? responsePage() : Response.json({})
  })
  const request = { query: '示例', entityType: 'ITEM' }
  const stream = await events(request)
  assert.equal(stream[0].engine, 'live')
  assert.equal(stream.find(event => event.sources).sources[0].source, 'wikipedia')
  assert.equal(stream.at(-1).cached, false)
  assert.equal(typeof stream.at(-1).generatedAt, 'number')
  found = false
  assert.equal((await events(request)).at(-1).code, 'NO_SOURCES')
  assert.equal(summaryCalls, 1)
})

test('实时检索在生成前过滤来源，按上下文去重统计，补查时保留第一轮资料', async t => {
  Object.assign(process.env, { LLM_API_KEY: 'fixture', SEARXNG_URL: 'https://search.example' })
  let context = ''
  let textSearches = 0
  let wikiSearches = 0
  stubProviders(t, (url, init) => {
    if (url.hostname === 'model.example') {
      const body = JSON.parse(String(init.body))
      if (body.max_tokens === 80) return completion({ intent: 'B' })
      if (body.max_tokens === 800) return completion({ plans: [] })
      if (body.max_tokens === 1400) return completion({ quality: 'partial', suggestedNextQuery: '补查' })
      context = body.messages[1].content
      return completion(validReport)
    }
    if (url.hostname === 'search.example') {
      textSearches++
      const second = url.searchParams.get('q') === '补查'
      return Response.json({ results: [
        { title: '来源', content: '排除', url: 'https://gov.cn.example/1' },
        { title: '来源', content: '排除', url: 'https://example.com/' },
        { title: '摘要', content: second ? '第二轮' : '第一轮', url: 'https://www.gov.cn/' + (second ? '2' : '1') },
      ] })
    }
    if (url.hostname === 'zh.wikipedia.org') wikiSearches++
    return Response.json({})
  })
  const stream = await events({ query: '示例', entityType: 'ITEM' })
  assert.match(context, /第一轮/)
  assert.match(context, /第二轮/)
  assert.doesNotMatch(context, /排除/)
  assert.equal(textSearches, 7)
  assert.equal(wikiSearches, 1)
  const stats = stream.find(event => event.source_stats).source_stats
  assert.deepEqual(stats.bySource, { searxng: 2 })
  assert.equal(stats.totalSources, 2)
})

test('模型异常不回退成演示报告，响应也不包含上游错误正文', async t => {
  process.env.LLM_API_KEY = 'fixture'
  stubProviders(t, (url, init) => {
    if (url.hostname === 'zh.wikipedia.org') return responsePage()
    if (url.hostname !== 'model.example') return Response.json({})
    return JSON.parse(String(init.body)).max_tokens === 80
      ? completion({ intent: 'C' }) : new Response('upstream diagnostic detail', { status: 500 })
  })
  const stream = await events({ query: '乔布斯' })
  assert.equal(stream.at(-1).code, 'RESEARCH_FAILED')
  assert.doesNotMatch(JSON.stringify(stream), /upstream diagnostic|cardType|mock/)
})

test('追问支持跨包中文和 CRLF，连接提前结束时不发送成功事件', async t => {
  process.env.LLM_API_KEY = 'fixture'
  let complete = true
  stubProviders(t, () => {
    const data = 'data: {"choices":[{"delta":{"content":"中文"}}]}\r\n\r\n' + (complete ? 'data: [DONE]' : '')
    return new Response(new ReadableStream({
      start(controller) {
        for (const byte of new TextEncoder().encode(data)) controller.enqueue(Uint8Array.of(byte))
        controller.close()
      },
    }))
  })
  const body = { query: '示例', cardType: 'verdict', payload: validReport.verdict, question: '哪一年？' }
  const stream = await events(body, 'ask')
  assert.equal(stream.find(e => e.chunk).chunk, '中文')
  assert.ok(stream.at(-1).done)
  complete = false
  assert.ok((await events(body, 'ask')).at(-1).error)
})

test('用户在意图判定时取消也会停止上游请求', { timeout: 3000 }, async t => {
  process.env.LLM_API_KEY = 'fixture'
  const controller = new AbortController()
  const aborted = new Promise<void>(resolve => {
    stubProviders(t, (_url, init) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        resolve()
        reject(init.signal?.reason)
      }, { once: true })
    }))
  })
  const response = await send('search', { query: '示例' }, controller.signal)
  assert.equal(response.status, 200)
  controller.abort()
  await aborted
})

function references(query: string) {
  return client(base + 'search/references?q=' + encodeURIComponent(query), { signal: AbortSignal.timeout(9000) })
}

test('公开资料仅访问免费来源，优先精确匹配、跨语言检索、过滤并去重', async t => {
  // 即使配置了私有服务，也不能向它们发送请求。
  Object.assign(process.env, {
    LLM_API_KEY: 'fixture', TAVILY_API_KEY: 'fixture', EXA_API_KEY: 'fixture',
    SEARXNG_URL: 'https://private.example', SERPER_API_KEY: 'fixture',
  })
  const calls: URL[] = []
  stubProviders(t, url => {
    calls.push(url)
    if (url.hostname === 'zh.wikipedia.org') return Response.json({
      query: { pages: [
        { index: 1, title: '相关主题', extract: '另一份资料' },
        { index: 2, title: '示例', extract: '内'.repeat(300), langlinks: [{ lang: 'en', title: 'Example' }] },
        { index: 3, title: '消歧义', extract: '消歧义条目', pageprops: { disambiguation: '' } },
      ] },
    })
    if (url.hostname === 'en.wikipedia.org') return Response.json({
      query: { pages: [{ index: 1, title: 'Example', extract: 'An example.' }] },
    })
    if (url.hostname === 'api.duckduckgo.com') return Response.json({
      Heading: '重复来源', AbstractURL: 'https://en.wikipedia.org/wiki/Example?utm_source=test', AbstractText: '重复',
      RelatedTopics: [
        { FirstURL: 'https://sohu.com/1', Text: '低质量来源' },
        { FirstURL: 'https://www.zhihu.com/question/1', Text: '低质量来源' },
        { FirstURL: 'https://www.example.com/1', Text: '独立来源' },
      ],
    })
    throw new Error('不应访问此服务')
  })
  const response = await references('示例')
  assert.equal(response.status, 200)
  const { success, sources } = await response.json()
  assert.ok(success)
  assert.equal(calls.length, 3)
  assert.equal(calls.find(url => url.hostname === 'en.wikipedia.org')?.searchParams.get('gsrsearch'), 'Example')
  assert.deepEqual(sources.map(source => source.title), ['示例', 'Example', '相关主题', '独立来源'])
  assert.equal(sources[0].snippet.length, 200)
  assert.deepEqual(Object.keys(sources[0]).sort(), ['snippet', 'source', 'title', 'url'])
})

test('公开资料限制条数且区分未命中和上游失败', async t => {
  let mode = 'success'
  stubProviders(t, url => {
    if (mode === 'empty') return Response.json({})
    if (mode === 'down' || url.hostname === 'api.duckduckgo.com') return new Response('private', { status: 500 })
    return Response.json({ query: { pages: Array.from({ length: 8 }, (_, index) => ({
      index, title: 'Example' + index, extract: 'Example ' + index,
    })) } })
  })
  const first = await references('test')
  assert.equal((await first.json()).sources.length, 8)
  mode = 'empty'
  assert.deepEqual(await (await references('test')).json(), { success: true, sources: [] })
  mode = 'down'
  const failed = await references('test')
  assert.equal(failed.status, 503)
  assert.doesNotMatch(await failed.text(), /private/)
})

test('公开资料拒绝空串、过长和受限检索词，不对外请求', async t => {
  const outgoing = stubProviders(t, () => { throw new Error('不应调用外部服务') })
  for (const term of [' ', 'q'.repeat(201)]) assert.equal((await references(term)).status, 400)
  assert.equal((await references('网络赌博')).status, 403)
  assert.equal(outgoing.mock.callCount(), 0)
})
