import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import { newWatch } from '../shared/watch.js'

// 仅在显式指向已初始化的本机专用测试库时启用，绝不读取应用的 DATABASE_URL。
const testUrl = process.env.OMNIVISION_TEST_DATABASE_URL
test('PostgreSQL · 注册、收藏、图谱、探索回退与缓存过期', {
  skip: !testUrl && '需要 OMNIVISION_TEST_DATABASE_URL',
}, async t => {
  const url = new URL(testUrl!)
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
  assert.equal(url.pathname, '/omnivision_test')
  assert.equal(url.search, '')
  process.env.DATABASE_URL = url.href
  process.env.JWT_SECRET = randomBytes(32).toString('hex')
  process.env.LLM_API_KEY = ''

  const { default: app } = await import('../src/server/app.js')
  const { getDb } = await import('../src/server/db.js')
  const { getOrCreateNode, getOrCreateEdge, writeStep } = await import('../src/server/services/exploreGraph.js')
  const { makeCacheKey, getCached, setCache } = await import('../src/server/services/searchCache.js')
  const { makeFinalCacheKey, getFinalCached, setFinalCache } = await import('../src/server/services/finalCardCache.js')
  const { findDemo } = await import('../src/server/services/mockEngine.js')
  const db = getDb()
  const marker = randomUUID()
  const docsKey = makeCacheKey(marker, 'wikipedia', { entityType: 'HUMAN' })
  const finalKey = makeFinalCacheKey(marker, 'HUMAN', {})
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port + '/api'
  const emails = [randomUUID() + '@example.org', randomUUID() + '@example.org']
  t.after(async () => {
    server.close()
    const users = await db.user.findMany({ where: { email: { in: emails } } })
    const userId = { in: users.map(user => user.id) }
    try {
      await db.$transaction([
        db.searchCache.deleteMany({ where: { cacheKey: docsKey } }),
        db.finalCardCache.deleteMany({ where: { cacheKey: finalKey } }),
        db.topicWatch.deleteMany({ where: { userId } }),
        db.explorationEdge.deleteMany({ where: { userId } }),
        db.explorationNode.deleteMany({ where: { userId } }),
        db.explorationStep.deleteMany({ where: { userId } }),
        db.explorationSession.deleteMany({ where: { userId } }),
        db.knowledgeItem.deleteMany({ where: { userId } }),
        db.knowledgeFolder.deleteMany({ where: { userId } }),
        db.relation.deleteMany({ where: { userId } }),
        db.entity.deleteMany({ where: { userId } }),
        db.user.deleteMany({ where: { id: userId } }),
      ])
    } finally {
      await db.$disconnect()
    }
  })

  async function request(path: string, token = '', body?: unknown, status = 200, method = body ? 'POST' : 'GET') {
    const response = await fetch(base + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: 'Bearer ' + token }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    })
    assert.equal(response.status, status, method + ' ' + path)
    return response.json()
  }

  assert.equal((await request('/health')).accounts, true)
  await request('/auth/me', '', undefined, 401)
  const credentials = { email: emails[0], password: randomBytes(18).toString('hex') }
  const { token, user } = await request('/auth/register', '', credentials)
  assert.deepEqual(Object.keys(user).sort(), ['displayName', 'email', 'id'])
  await request('/auth/register', '', credentials, 409)
  await request('/auth/register', '', { ...credentials, password: '长'.repeat(25) }, 400)
  assert.equal((await request('/auth/login', '', credentials)).user.id, user.id)
  assert.equal((await request('/auth/me', token)).user.id, user.id)
  const { token: second } = await request('/auth/register', '', { ...credentials, email: emails[1] })

  const { folder } = await request('/folders', token, { name: ' 测试项目 ' })
  assert.equal(folder.name, '测试项目')
  await request('/folders', token, { name: folder.name }, 409)
  const item = {
    sourceQuery: 'Alpha', entityName: 'Alpha', cardType: 'verdict',
    cardPayload: { title: '一张卡片' }, folderId: folder.id,
    sources: [{ title:'参考资料', url:'https://example.org/item' }],
  }
  await request('/library', second, item, 404)
  await request('/library', token, { ...item, cardPayload: {} }, 400)
  const { id: cardId } = await request('/library', token, item)
  assert.deepEqual((await request('/folders/'+folder.id+'/items',token)).items[0].sources, item.sources)
  assert.deepEqual((await request('/library?ids='+cardId,second)).items,[])
  assert.deepEqual((await request('/library?ids='+cardId,token)).items[0].sources,item.sources)
  assert.equal((await request('/library?q=alpha', token)).items[0].id, cardId)
  assert.equal((await request('/library?q=%25', token)).items.length, 0)
  assert.equal((await request('/library/stats', token)).stats.byEntityType.null, 1)
  assert.equal((await request('/folders', token)).folders[0].itemCount, 1)
  assert.equal((await request('/folders/' + folder.id + '/generate-graph', token, {})).graph.nodeCount, 1)
  await request('/library/' + cardId, token, {}, 400, 'PATCH')
  await request('/library/' + cardId, second, { folderId: null }, 404, 'PATCH')
  await request('/library/' + cardId, token, { folderId: null }, 200, 'PATCH')
  assert.equal((await request('/library?folderId=null', token)).items[0].id, cardId)
  assert.equal((await request('/folders', token)).folders[0].itemCount, 0)
  await request('/library/' + cardId, token, { folderId: folder.id }, 200, 'PATCH')
  await request('/folders/' + folder.id, token, undefined, 200, 'DELETE')
  assert.equal((await request('/library?folderId=null', token)).items[0].id, cardId)

  const userId = user.id
  const [sourceId, targetId, third] = [randomUUID(), randomUUID(), randomUUID()]
  await db.entity.createMany({ data: [sourceId, targetId, third].map(id => ({ id, userId, name: id })) })
  await db.relation.createMany({
    data: [[sourceId, third], [targetId, third], [sourceId, targetId]].map(([fromEntityId, toEntityId]) =>
      ({ userId, fromEntityId, toEntityId, relationType: '关联' })),
  })
  await request('/graph/merge', token, { sourceId, targetId })
  const graph = await request('/graph', token)
  assert.equal(graph.edges.length, 1)
  assert.equal(graph.edges[0].source, targetId)

  const { folder: timelineFolder } = await request('/folders', token, { name: '时间线' })
  const timelineItem = {
    ...item, cardType: 'timeline', folderId: timelineFolder.id,
    cardPayload: { events: [{ year: '2020', title: '测试里程碑', description: '测试描述' }] },
  }
  await Promise.all([request('/library', token, timelineItem), request('/library', token, timelineItem)])
  const folderPath = '/folders/' + timelineFolder.id
  await request(folderPath + '/generate-graph', token, {})
  const snapshot = (await request(folderPath + '/generate-graph', token, {})).graph
  assert.equal(snapshot.nodeCount, 2)
  assert.equal(snapshot.edgeCount, 1)
  assert.equal(snapshot.edges[0].cardIds.length, 2)
  assert.equal(snapshot.nodes[0].degree, 1)
  assert.equal(snapshot.version, 2)
  assert.equal((await request(folderPath + '/graph', token)).graph.version, 2)
  assert.equal((await request('/graph', token)).edges.length, 2)

  const [firstCard, lastCard] = snapshot.edges[0].cardIds
  await request('/library/'+firstCard,token,undefined,200,'DELETE')
  const updated = (await request(folderPath + '/graph',token)).graph
  assert.equal(updated.version, 3)
  assert.deepEqual(updated.edges[0].cardIds, [lastCard])
  assert.equal((await request('/graph', token)).edges.length, 2)
  await request('/library/'+lastCard,token,undefined,200,'DELETE')
  assert.equal((await request('/graph', token)).edges.length, 1)
  assert.equal((await request(folderPath + '/graph',token)).graph.edgeCount, 0)

  // 新卡片复用旧版节点和边后再删除，保留无法追溯到具体卡片的历史数据。
  const reused = await request('/library',token,{
    ...item,entityName:targetId,sourceQuery:targetId,folderId:null,cardType:'gameplay',
    cardPayload:{stakeholders:[{name:third,position:'参与者',interest:'研究'}],relations:[{from:targetId,to:third,relation:'关联'}],dynamics:'测试'},
  })
  assert.deepEqual((await request('/graph',token)).edges[0].cardIds,[reused.id])
  await request('/library/'+reused.id,token,undefined,200,'DELETE')
  assert.equal((await request('/graph',token)).edges.length,1)
  const { fields, checkSaved } = await import('../src/server/services/watchService.js')
  const state = newWatch(randomUUID(), marker, 6)
  const watch = await db.topicWatch.create({data:{id:state.id,userId,topic:marker,...fields(state)}})
  const path = '/watch/'+state.id
  assert.equal((await fetch(base+'/watch/scheduled')).status,401)
  assert.deepEqual((await request('/watch',second)).watches,[])
  await request(path,second,{action:'delete'},404)
  assert.equal((await request('/watch/due',second,{})).checked,0)
  let n = 0
  const run = () => checkSaved(watch,async () => { n++; return item.sources })
  assert.equal((await Promise.all([run(),run()])).filter(Boolean).length,1)
  assert.equal(n,1)
  assert.equal((await request('/watch',token)).watches[0].entries[0].url,item.sources[0].url)
  await request(path,token,{action:'read'})
  await request(path,token,{action:'pause'})
  const paused=(await request('/watch',token)).watches[0]
  assert.equal(paused.paused,true)
  assert.equal((await request('/watch/due',token,{})).checked,0)
  assert.ok(paused.lastRead>=paused.lastChecked)
  assert.equal(await run(),false)
  await request(path,token,{action:'delete'})
  assert.deepEqual((await request('/watch',token)).watches,[])

  const { session } = await request('/explore/sessions', token, { seedLabel: '初始节点' })
  const sessionId = session.id
  const sessionPath = '/explore/sessions/' + sessionId
  let previous = (await request(sessionPath, token)).nodes[0].id
  for (const stepIndex of [1, 2]) {
    const node = await getOrCreateNode(userId, sessionId, '节点' + stepIndex, 'ITEM', stepIndex)
    const edge = await getOrCreateEdge(userId, sessionId, previous, node.id, '关联', stepIndex)
    await writeStep(userId, sessionId, {
      stepIndex, targetNodeId: previous, targetLabel: '测试', question: '测试问题', answerSummary: '测试答复',
      addedNodeIds: [node.id], addedEdgeIds: [edge.id], sources: [],
    })
    previous = node.id
  }
  await request(sessionPath + '/steps/1', second, undefined, 404, 'DELETE')
  const reverted = await request(sessionPath + '/steps/1', token, undefined, 200, 'DELETE')
  assert.equal(reverted.session.stepCount, 1)
  assert.equal(reverted.nodes.length, 2)
  assert.equal(reverted.edges.length, 0)
  assert.equal(reverted.steps[0].stepIndex, 1)
  assert.deepEqual(reverted.steps[0].addedEdgeIds, [])
  await request(sessionPath, token, undefined, 200, 'DELETE')
  assert.equal(await db.explorationNode.count({ where: { sessionId } }), 0)
  assert.equal(await db.explorationStep.count({ where: { sessionId } }), 0)

  const fixture = findDemo('乔布斯')!
  const doc = { ...fixture.sources[0], source: 'wikipedia' as const, content: '缓存测试', rank: 0 }
  await setCache(docsKey, marker, 'wikipedia', undefined, { docs: [doc] })
  await setFinalCache(finalKey, marker, 'HUMAN', fixture)
  assert.deepEqual((await getCached(docsKey))?.docs, [doc])
  assert.equal((await getFinalCached(finalKey))?.stale, false)
  const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000)
  await db.searchCache.update({ where: { cacheKey: docsKey }, data: { createdAt: twoDaysAgo } })
  await db.finalCardCache.update({ where: { cacheKey: finalKey }, data: { createdAt: twoDaysAgo } })
  assert.equal(await getCached(docsKey), null)
  assert.equal(await getFinalCached(finalKey), null)
  assert.equal((await getFinalCached(finalKey, true))?.stale, true)
  await db.finalCardCache.update({
    where: { cacheKey: finalKey },
    data: { createdAt: new Date(Date.now() - 8 * 86_400_000) },
  })
  assert.equal(await getFinalCached(finalKey, true), null)
})
