import 'fake-indexeddb/auto'
import {test,beforeEach} from 'node:test'
import assert from 'node:assert/strict'
import {collect, bulkEdit, db, dump, parseBackup, restore, remove} from '../src/workbench/db'
import {buildAtlas} from '../src/workbench/atlasModel'
import {kit} from '../src/workbench/kit'
import {digest,needsReview} from '../src/workbench/digest'
import {refreshWatch} from '../src/workbench/watchLocal'
import {isStudy} from '../src/workbench/researchSchema'
import {newWatch,recordCheck,HOUR} from '../shared/watch'

beforeEach(async()=>{
  await Promise.all([db.docs.clear(),db.watches.clear(),db.sessions.clear()])
})

test('本机并发收藏防重，批量操作失败时回滚，更改和删除后图谱保留其他证据',async()=>{
  const inserted=await Promise.all([collect(kit[0]),collect({...kit[0],text:kit[0].text+'  '})])
  assert.equal(inserted.filter(r=>r.inserted).length,1)
  const {doc}=inserted[0]
  assert.equal((await collect({...kit[0],text:'同一来源'})).inserted,false)
  const copy=await collect({...kit[0],originId:'copy',text:'另一份资料'})
  const all=()=>db.docs.toArray().then(rows=>buildAtlas(rows))
  assert.equal((await all()).edges[0].mentions.length,2)
  await assert.rejects(bulkEdit([{id:doc.id,changes:{title:'新标题'}},{id:'missing',changes:{folder:'专题'}}]))
  assert.equal((await db.docs.get(doc.id)).title,kit[0].title)
  await remove(copy.doc.id)
  assert.equal((await all()).edges[0].mentions.length,1)
  await remove(doc.id)
  assert.equal((await all()).edges.length,0)
})

test('备份先验证再合并，防止旧备份覆盖和导入后自动联网',async()=>{
  const {doc}=await collect(kit[1])
  await db.watches.add(newWatch('w','苹果',6))
  const raw=await dump()
  const file=parseBackup(raw,isStudy)
  assert.equal(await restore(file),0)
  await db.watches.clear()
  await bulkEdit([{id:doc.id,changes:{title:'保留编辑'}}])
  assert.equal(await restore(file),1)
  assert.equal((await db.watches.get('w')).paused,true)
  assert.equal((await db.docs.get(doc.id)).title,'保留编辑')
  const invalid=JSON.parse(raw)
  invalid.docs[0].sources[0].url='javascript:void(0)'
  assert.throws(()=>parseBackup(JSON.stringify(invalid),isStudy))
  assert.throws(()=>parseBackup(JSON.stringify({...JSON.parse(raw),sessions:[{id:'a',updatedAt:0,data:{id:'b'}}]}),()=>true))
  assert.equal(await db.docs.count(),1)
})

test('主题摘要变更有记录，无变化不重置时间，周报按本地周一分界',async()=>{
  const now=new Date(2026,0,5,0,1).getTime()
  const initial=recordCheck(newWatch('w','苹果',24),kit[0].sources,now-120000)
  assert.equal(initial.nextCheck,now-120000+24*HOUR)
  const same=recordCheck(initial,kit[0].sources,now)
  assert.deepEqual(same.entries,initial.entries)
  assert.equal(digest([],[same],0,now).sources.length,0)
  assert.equal(digest([],[same],1,now).sources.length,1)
  const changed=recordCheck(same,[{...kit[0].sources[0],snippet:'有新证据'}],now)
  assert.equal(changed.entries.length,1)
  assert.equal(changed.entries[0].changed,true)
  assert.equal(changed.entries[0].previous.foundAt,now-120000)
  assert.equal(changed.entries[0].previous.title,kit[0].sources[0].title)
  const {doc}=await collect(kit[0])
  const older=now-91*24*HOUR
  const week=digest([{...doc,createdAt:older,updatedAt:older},{...doc,...kit[1],id:'y',createdAt:now}],[changed],0,now)
  assert.equal(week.stale.length,1)
  assert.ok(needsReview({...week.stale[0],updatedAt:now},now))
  assert.ok(!needsReview({...week.stale[0],reviewedAt:now},now))
  assert.equal(week.added.length,1)
  assert.ok(week.bridges.some(([label])=>label==='苹果'))
  assert.ok(week.gaps.includes('iTunes'))
  assert.match(week.text,/有新证据/)
})

test('两个标签页同时补查仅请求一次，取消订阅后迟到的响应不能恢复记录',async t=>{
  await db.watches.add(newWatch('w','苹果',6))
  let finish:(r:Response)=>void,started:()=>void
  const ready=new Promise<void>(resolve=>{started=resolve})
  const request=t.mock.method(globalThis,'fetch',()=>new Promise<Response>(resolve=>{finish=resolve;started()}))
  const check=refreshWatch('w')
  await ready
  await refreshWatch('w')
  assert.equal(request.mock.callCount(),1)
  await db.watches.delete('w')
  finish(Response.json({sources:kit[0].sources}))
  await check
  assert.equal(await db.watches.count(),0)
})
