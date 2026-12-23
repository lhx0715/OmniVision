import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { once } from 'node:events'
import type { Server } from 'node:http'

// 每个测试文件使用独立进程，隔离开发者 .env 中的服务配置。
process.env.DATABASE_URL = ''
process.env.JWT_SECRET = ''
process.env.LLM_API_KEY = ''
process.env.CORS_ORIGINS = 'https://app.example.org'

let server: Server
let base: string

before(async () => {
  const { default: app } = await import('../src/server/app.js')
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  base = 'http://127.0.0.1:' + address.port + '/api'
})
after(() => { server?.close() })

test('零配置可查询功能状态，且只允许声明的跨域来源', async () => {
  const allowed = await fetch(base + '/health', { headers: { Origin: 'https://app.example.org' } })
  assert.equal(allowed.status, 200)
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://app.example.org')
  assert.equal(allowed.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await allowed.json(), {
    success: true, message: 'ok', engine: 'mock', accounts: false, database: false,
  })
  const external = await fetch(base + '/health', { headers: { Origin: 'https://other.example.org' } })
  assert.equal(external.headers.get('access-control-allow-origin'), null)
})

test('未配置数据库时明确告知账号、知识库和图谱不可用', async () => {
  for (const path of ['/auth/me', '/library', '/graph', '/explore/sessions', '/folders']) {
    const response = await fetch(base + path)
    assert.equal(response.status, 503, path)
    assert.equal((await response.json()).code, 'ACCOUNTS_DISABLED')
  }
})

test('错误 JSON 和过大的表单有明确状态，响应不回显正文', async () => {
  for (const [body, status] of [['{"invalid":', 400], ['{"invalid":"' + 'a'.repeat(9000) + '"}', 413]] as const) {
    const response = await fetch(base + '/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })
    assert.equal(response.status, status)
    const data = await response.json()
    assert.equal(data.success, false)
    assert.doesNotMatch(data.error, /invalid/)
  }
  assert.equal((await fetch(base + '/health/extra')).status, 404)
})

test('图谱只补充卡片中可核实的实体，模型中止时仍保留现有结构', async t => {
  const { extractCardGraphToMemory } = await import('../src/server/services/graphExtractor.js')
  const card = {
    sourceQuery: '主题', entityName: '主题', entityType: 'ITEM' as const, cardType: 'timeline' as const,
    cardPayload: { events: [{ year: '2020', title: '新发布', description: '一项新产品' }] },
  }
  const content = JSON.stringify({ relations: [
    { from: '主题', to: '新产品', relation: '推出' },
    { from: '主题', to: '未出现的实体', relation: '推出' },
  ] })
  const fake = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { content } }] }),
  )
  process.env.LLM_API_KEY = 'local-stub'
  try {
    const extracted = await extractCardGraphToMemory(card)
    assert.deepEqual(extracted.nodes.map(node => node.label), ['主题', '新发布', '新产品'])
    const local = await extractCardGraphToMemory(card, AbortSignal.abort())
    assert.deepEqual(local.nodes.map(node => node.label), ['主题', '新发布'])
    assert.equal(fake.mock.callCount(), 1)
  } finally {
    process.env.LLM_API_KEY = ''
  }
})
