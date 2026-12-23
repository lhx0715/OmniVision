'use strict'
// Run from OmniVision with OV_URL=<canonical origin>. No production credentials.
// All production POST routes are intercepted, including search and compare.
// A local development server may run its own demo POST endpoints after a mock-only health check.
const {chromium}=require('playwright')
const {expect:baseExpect}=require('@playwright/test')
const {readFile}=require('node:fs/promises')
const assert=require('node:assert/strict')
require('tsx/cjs')
const {findDemo,demoOptions,demoComparison}=require('../src/server/services/mockEngine.ts')
const {DEMO_TOPICS}=require('../shared/demo.ts')
const url=new URL(process.env.OV_URL||'http://localhost:5173')
const isDev=url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)
assert.ok(url.protocol==='https:'||isDev)
assert.ok(!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash)
const expect=baseExpect.configure({timeout:12000})
const errors=[]
const metrics={desktop:0,mobile:0}
const short=e=>String(e?.message||e).replaceAll(/https?:\/\/\S+/g,'[link]').slice(0,550)
const sse=(route,events)=>route.fulfill({status:200,contentType:'text/event-stream; charset=utf-8',body:events.map(event=>'data: '+JSON.stringify(event)+'\n\n').join('')})
async function check(browser,mobile){
  const mode=mobile?'mobile':'desktop',log=(...args)=>console.log(mode,...args)
  const faults=[]
  const activity={demoAPIonLocalhost:0,simulatedSearch:0,simulatedCompare:0,simulatedReferences:0,errorFixtures:0}
  const context=await browser.newContext({baseURL:url.origin,viewport:mobile?{width:375,height:812}:{width:1400,height:930},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',locale:'zh-CN',acceptDownloads:true})
  let engine='',fakeError=false,referencesFailed=false
  const demoAllowed=()=>isDev&&engine==='mock'&&process.env.OV_FIXTURES_ONLY!=='1'
  const page=await context.newPage()
  page.setDefaultTimeout(16000)
  page.setDefaultNavigationTimeout(35000)
  page.on('pageerror',e=>faults.push(short(e)))
  page.on('response',res=>{if(res.status()>=400)faults.push([res.status(),new URL(res.url()).pathname])})
  await context.route('**/*',async route=>{
    const request=route.request(),u=new URL(request.url()),path=u.pathname
    const block=()=>{faults.push(['blocked',request.method(),u.origin===url.origin?path:'external']);return route.abort('blockedbyclient')}
    if(u.origin!==url.origin)return block()
    if(request.method()==='GET'){
      if(!path.startsWith('/api/')||path==='/api/health')return route.continue()
      if(path==='/api/search/references'&&u.searchParams.get('q')==='苏轼'){
        activity.simulatedReferences++
        if(referencesFailed)return route.fulfill({json:{success:false,error:'公开资料服务暂时不可用'}})
        return route.fulfill({json:{success:true,sources:[{title:'苏轼',source:'wikipedia',url:'https://zh.wikipedia.org/wiki/苏轼',snippet:'北宋文学家'}]}})
      }
      return block()
    }
    if(request.method()!=='POST'||!['/api/search','/api/compare'].includes(path)||!engine)return block()
    const data=request.postDataJSON()
    if(path==='/api/search'){
      const q=data.query
      if(fakeError){
        activity.errorFixtures++
        return sse(route,[{engine:'mock'}]) // deliberate premature end to validate the stream error UI
      }
      if(![...DEMO_TOPICS,'苏轼','苹果'].includes(q))return block()
      if(demoAllowed()){activity.demoAPIonLocalhost++;return route.continue()}
      activity.simulatedSearch++
      const demo=findDemo(q,data.entityType)
      if(demo)return sse(route,[{engine:'mock'},{sources:demo.sources},...demo.cards,{done:true,entityType:demo.entityType}])
      const options=demoOptions(q)
      return sse(route,[{engine:'mock'},options.length?{needsClarify:true,options}:{error:true,message:'本地示例中没有该主题。'}])
    }
    const summary=demoComparison(data.queryA,data.queryB)
    if(!summary)return block()
    if(demoAllowed()){activity.demoAPIonLocalhost++;return route.continue()}
    activity.simulatedCompare++
    return sse(route,[{chunk:summary},{done:true}])
  })
  const btn=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const label=(name,root=page)=>root.getByLabel(name,{exact:true})
  const link=(name,root=page)=>root.getByRole('link',{name,exact:true})
  const query=label('搜索查询')
  const articles=page.getByRole('article')
  const home=async()=>{
    if(new URL(page.url()).pathname==='/studio'){
      if(await btn('关闭窗口').isVisible())await btn('关闭窗口').click()
      await link('返回全景检索').click()
      await query.waitFor()
      if(await btn('首页').isVisible())await btn('首页').click()
      await expect(btn('全景检索')).toHaveAttribute('aria-pressed','true')
      return
    }
    const result=await page.goto('/',{waitUntil:'domcontentloaded'})
    assert.equal(result.status(),200)
    assert.equal(new URL(result.url()).origin,url.origin)
    await query.waitFor()
  }
  const noOverflow=async key=>{
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)
    assert.ok(overflow<=1,key+' overflow '+overflow)
  }
  const run=async(name,fn)=>{
    try{await fn();log('PASS',name);metrics[mode]++}catch(e){
      const msg=mode+' '+name+' '+short(e);errors.push(msg);console.error('FAIL',msg)
    }
  }
  const exportFile=async (format,phrases)=>{
    await btn('导出报告').click()
    const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:new RegExp('下载 '+format)}).click()])
    const text=await readFile(await file.path(),'utf8')
    assert.ok(file.suggestedFilename().endsWith(format==='HTML'?'.html':'.md'))
    for(const phrase of phrases)assert.ok(text.includes(phrase),'missing '+phrase)
  }
  try{
    await home()
    const health=await page.evaluate(async()=>{
      const response=await fetch('/api/health',{credentials:'omit',redirect:'error',cache:'no-store'})
      if(!response.ok)throw Error('health '+response.status)
      const {success,engine,accounts,database}=await response.json()
      return {success,engine,accounts,database}
    })
    assert.equal(health.success,true)
    assert.ok(['mock','live'].includes(health.engine))
    engine=health.engine
    log('Health',JSON.stringify(health),'search path',demoAllowed()?'localhost real mock endpoints':'intercepted project sample responses')
    await run('homepage, guide, images, keyboard, labels',async()=>{
      await expect(page).toHaveTitle(/全知视界/)
      await expect(page.getByRole('heading',{name:'探索主题'})).toBeVisible()
      await page.keyboard.press('/')
      await expect(query).toBeFocused()
      await expect(btn('提交搜索')).toBeDisabled()
      await query.fill('苹果')
      await btn('清空输入').click()
      await expect(query).toHaveValue('')
      await btn('查看全部').click()
      await expect(page.locator('.topic-grid .topic')).toHaveCount(6)
      await expect.poll(()=>page.locator('.topic-grid img').evaluateAll(imgs=>imgs.filter(i=>i.complete&&i.naturalWidth>0).length)).toBe(6)
      if(!mobile){
        await btn('使用指南').click()
        await expect(page.getByRole('dialog')).toContainText('快捷键')
        await page.keyboard.press('Escape')
      }
      await noOverflow('homepage')
    })
    await run('disambiguation, report, proof, raw series, filters, Markdown',async()=>{
      await home()
      await query.fill('苹果')
      await query.press('Enter')
      await page.getByRole('button',{name:/iPhone/}).click()
      await expect(articles).toHaveCount(6)
      await expect(query).toHaveValue('iPhone')
      await page.getByRole('button',{name:/参考来源/}).click()
      await expect(page.getByRole('region',{name:'参考来源列表'}).getByRole('link').first()).toHaveAttribute('href',/^https:/)
      await page.getByText('查看原始数据').click()
      await expect(page.getByRole('table')).toContainText('2013')
      const modes=page.getByRole('group',{name:'信息视角切换'})
      for(const [name,n] of [['数据',4],['争议',2],['关系',2],['全部',6]]){
        await btn(name,modes).click()
        await expect(articles).toHaveCount(n)
      }
      await noOverflow('report')
      await exportFile('Markdown',['iPhone','2013','https://','趋势分析','本地历史示例'])
    })
    await run('private archive search, restore snapshot, delete one',async()=>{
      await btn('首页').click()
      await btn('打开情报档案库').click()
      await label('搜索档案').fill('iph')
      await page.getByRole('dialog').getByRole('button',{name:/^iPhone/}).click()
      await expect(page.getByText(/本次会话快照/)).toBeVisible()
      await btn('打开情报档案库').click()
      await btn('删除档案 iPhone').click()
      await expect(page.getByText(/完成首次检索/)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(articles).toHaveCount(6)
    })
    await run('all six demo profiles via topic cards',async()=>{
      await home()
      for(const topic of DEMO_TOPICS){
        await btn('查看全部').click()
        await btn('检索'+topic).click()
        await expect(articles).toHaveCount(6)
        await expect(query).toHaveValue(topic)
        await expect(page.locator('.results-area')).toContainText(findDemo(topic).cards[0].payload.title)
        await btn('首页').click()
      }
    })
    await run('compare input validation, swap, summary, 12 cards, HTML + Markdown, reopen, collect',async()=>{
      await home()
      await btn('双项对比').click()
      await query.fill('马斯克')
      const secondary=label('对比查询')
      await secondary.fill('马斯克')
      await expect(page.getByRole('alert')).toContainText('请选择两个不同')
      await expect(btn('提交搜索')).toBeDisabled()
      await secondary.fill('乔布斯')
      await btn('交换顺序').click()
      await expect(query).toHaveValue('乔布斯')
      await expect(secondary).toHaveValue('马斯克')
      await btn('提交搜索').click()
      await expect(page.getByText('对比摘要')).toBeVisible()
      await expect(articles).toHaveCount(12)
      await expect(page.getByRole('button',{name:/参考来源/})).toHaveCount(2)
      for(const format of ['Markdown','HTML'])await exportFile(format,['乔布斯 vs 马斯克','对比摘要','趋势分析','特斯拉','iTunes','https://','本地历史示例'])
      await noOverflow('comparison')
      await page.reload()
      await btn('打开情报档案库').click()
      await page.getByRole('dialog').getByRole('button',{name:/^乔布斯 vs 马斯克/}).click()
      await expect(articles).toHaveCount(12)
      await btn('收藏报告').click()
      await link('查看收藏').click()
      await expect(page.getByRole('dialog')).toContainText('乔布斯 vs 马斯克')
    })
    await run('unknown term, explicit references, retry, source link (fixtures)',async()=>{
      await home()
      await query.fill('苏轼')
      await query.press('Enter')
      await expect(page.getByRole('alert')).toContainText('本地示例')
      assert.equal(activity.simulatedReferences,0)
      referencesFailed=true
      if(engine==='mock')await btn('联网查资料').click()
      else {
        await btn('关闭错误').click()
        await btn('公开资料').click()
        await query.fill('苏轼')
        await query.press('Enter')
      }
      await expect(page.locator('.public-results')).toContainText('公开资料服务暂时不可用')
      referencesFailed=false
      await btn('重试',page.locator('.public-results')).click()
      await expect(page.getByRole('link',{name:/北宋文学家/})).toHaveAttribute('href',/^https:\/\/zh.wikipedia.org\//)
      await btn('收藏摘要').click()
      await link('查看收藏').click()
      await expect(page.getByRole('dialog')).toContainText('北宋文学家')
    })
    await run('truncated SSE and recovery (simulated stream interruption)',async()=>{
      await home()
      fakeError=true
      try{
        await query.fill('iPhone')
        await query.press('Enter')
        await expect(page.getByRole('alert')).toContainText('数据流提前中断')
        await btn('关闭错误').click()
      }finally{fakeError=false}
      await btn('检索马斯克').click()
      await expect(articles).toHaveCount(6)
    })
    await run('navigation, guest-only account entry points, SPA fallback',async()=>{
      await home()
      await link('个人知识库').click()
      await expect(page.locator('.os-title')).toContainText('2 份资料')
      await link('返回全景检索').click()
      await link('知识图谱').click()
      await expect(page.locator('.os-title')).toContainText('知识图谱')
      await noOverflow('atlas')
      for(const path of ['/library','/graph','/explore','/graph-library']){
        const r=await page.goto(path,{waitUntil:'domcontentloaded'})
        assert.equal(r.status(),200)
        await expect(page.getByText(/请先登录以/)).toBeVisible()
      }
      await page.goto('/ov-smoke-unmatched-page',{waitUntil:'domcontentloaded'})
      await expect(page.locator('main')).toContainText('页面不存在')
      await link('返回检索').click()
      await expect(query).toBeVisible()
    })
  }finally{
    await context.close()
    if(faults.length)errors.push(mode+' faults '+JSON.stringify(faults))
    log('requests',JSON.stringify(activity),'errors',JSON.stringify(faults))
  }
}
;(async()=>{
  const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true})
  try{
    for(const mobile of [false,true]) {
      try { await check(browser,mobile) } catch(e) { errors.push(short(e)) }
    }
  }finally{await browser.close()}
  console.log('SKIP live model, live public web, account operations, all production POSTs')
  console.log(errors.length?'FAILED '+JSON.stringify(errors):'PASS '+JSON.stringify(metrics))
  if(errors.length)process.exitCode=1
})().catch(e=>{console.error(short(e));process.exitCode=1})
