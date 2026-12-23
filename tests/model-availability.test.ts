import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { modelUnavailable, recordModelRejection, refreshModelAvailability } from '../src/server/services/modelAvailability.js'

Object.assign(process.env, { DATABASE_URL: '', JWT_SECRET: '', LLM_BASE_URL: 'https://api.deepseek.com/v1/', LLM_API_KEY: 'fixture' })

test('模型不可用时演示检索与本地研究仍可用，检查合并、响应不含额度，恢复后自动启用', async t => {
  const { default: app } = await import('../src/server/app.js')
  const srv = app.listen(0, '127.0.0.1')
  await once(srv, 'listening')
  t.after(() => { srv.close() })
  const addr = srv.address()
  assert.ok(addr && typeof addr !== 'string')
  const base = 'http://127.0.0.1:' + addr.port + '/api'
  const local = globalThis.fetch
  let ready = false, calls = 0
  const now = Date.now()
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls++
    assert.equal(url, 'https://api.deepseek.com/user/balance')
    assert.equal(init.redirect, 'error')
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer fixture')
    return Response.json({ is_available: ready, balance_infos: [{ total_balance: 'private' }] })
  })
  await Promise.all([refreshModelAvailability(), refreshModelAvailability()])
  const health = async () => (await local(base + '/health')).json()
  assert.deepEqual(await health(), { success: true, message: 'ok', engine: 'mock', modelUnavailable: true, accounts: false, database: false })
  const options = await (await local(base + '/research/capabilities')).json()
  assert.equal(options.analysis, false)
  assert.equal((await (await local(base + '/ingest/capabilities')).json()).organize, false)
  const response = await local(base + '/search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'iPhone' }) })
  const events = await response.text()
  assert.match(events, /"engine":"mock"/)
  assert.match(events, /"done":true/)
  assert.equal(calls, 1)
  ready = true
  t.mock.method(Date, 'now', () => now + 65_000)
  assert.equal((await health()).engine, 'live')
  assert.equal(calls, 2)
  recordModelRejection(402)
  assert.equal(modelUnavailable(), true)
})

test('其他兼容服务的凭据不会发往 DeepSeek，网络故障不等同于欠费', async t => {
  const fake = t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline') })
  process.env.LLM_API_KEY = 'another-key'
  for (const url of ['https://api.deepseek.com.example/v1', 'https://model.example/v1', 'http://api.deepseek.com', 'https://api.deepseek.com/custom']) {
    process.env.LLM_BASE_URL = url
    await refreshModelAvailability()
    assert.equal(modelUnavailable(), false)
  }
  assert.equal(fake.mock.callCount(), 0)
  process.env.LLM_BASE_URL = 'https://api.deepseek.com'
  await refreshModelAvailability()
  assert.equal(fake.mock.callCount(), 1)
  assert.equal(modelUnavailable(), false)
})
