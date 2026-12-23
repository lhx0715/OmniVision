'use strict'
const {chromium}=require('playwright')
const {expect:baseExpect}=require('@playwright/test')
const expect=baseExpect.configure({timeout:10000})
const {zipSync,strToU8}=require('fflate')
const {readFile}=require('node:fs/promises')
const assert=require('node:assert/strict')
const url=new URL(process.env.OV_URL || 'http://localhost:5173')
assert.ok(url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname)))
assert.ok(!url.search && !url.hash && url.pathname==='/' && !url.username && !url.password,'OV_URL must be the origin only')
const allowedGet=new Set(['/api/health','/api/ingest/capabilities','/api/research/capabilities'])
const errors=[]
const serial=v=>String(v).replaceAll(url.origin,'').replaceAll(/https?:\/\/\S+/g,'[redacted]').slice(0,550)
async function fixtures(browser) {
  const page=await browser.newPage({viewport:{width:780,height:230},serviceWorkers:'block'})
  try{
    await page.setContent('<main style="font:36px Arial">Product history 2007</main>')
    const pdf=await page.pdf()
    await page.setContent('<div style="display:inline-block;padding:35px;font:62px Arial;white-space:nowrap;background:white;color:black">APPLE HISTORY 2007</div>')
    const ocr=await page.locator('div').screenshot()
    const word=Buffer.from(zipSync({'word/document.xml':strToU8('<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>苹果公司于2007年发布了 iPhone。</w:t></w:r></w:p></w:body></w:document>')}))
    const file=(name,mimeType,content)=>({name,mimeType,buffer:Buffer.from(content)})
    return [
      file('产品发布.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document',word),
      file('发布记录.pdf','application/pdf',pdf),
      file('讲座.vtt','text/vtt','WEBVTT\n\n00:01.000 --> 00:04.000\n测试字幕内容'),
      file('课堂.txt','text/plain','本周课后阅读涵盖第一代智能手机和消费电子的发展历程。'),
      file('重复.txt','text/plain','本周课后阅读涵盖第一代智能手机和消费电子的发展历程。'),
      file('设计记录.md','text/markdown','# 设计与交互\n关于触摸交互技术的读书笔记。'),
      file('测试图.png','image/png',ocr),
    ]
  }finally{await page.close()}
}
async function run(browser,mobile,uploads) {
  const mode=mobile?'mobile':'desktop'
  const log=(...v)=>console.log(mode,...v)
  const size=mobile?{width:375,height:812}:{width:1400,height:920}
  const blocked=[], failed=[], pageErrors=[]
  const makePage=async()=>{
    const ctx=await browser.newContext({locale:'zh-CN',baseURL:url.origin, viewport:size, isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',acceptDownloads:true})
    const page=await ctx.newPage()
    page.setDefaultTimeout(25000)
    page.setDefaultNavigationTimeout(35000)
    await ctx.route('**/*',async route=>{
      const req=route.request()
      const u=new URL(req.url())
      if(req.method()!=='GET'||u.origin!==url.origin||u.pathname.startsWith('/api/')&&!allowedGet.has(u.pathname)){
        blocked.push([req.method(),u.origin===url.origin?u.pathname:'external'])
        return route.abort('blockedbyclient')
      }
      return route.continue()
    })
    page.on('pageerror',e=>pageErrors.push(serial(e.message)))
    page.on('response',r=>{if(r.status()>=400)failed.push([r.status(),new URL(r.url()).pathname])})
    return page
  }
  let p=await makePage()
  const goto=async path=>{
    const r=await p.goto(path,{waitUntil:'domcontentloaded'})
    assert.equal(r.status(),200,path+' status')
    assert.equal(new URL(r.url()).origin,url.origin)
  }
  const b=(name,root=p)=>root.getByRole('button',{name,exact:true})
  const label=(name,root=p)=>root.getByLabel(name,{exact:true})
  const dialog=()=>p.getByRole('dialog')
  const wait=locator=>locator.waitFor({state:'visible'})
  const screen=async name=>{
    const width=await p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)
    assert.ok(width<=1,name+' overflow '+width)
  }
  const download=async name=>{
    const pending=p.waitForEvent('download')
    await b(name).click()
    const result=await pending
    return {name:result.suggestedFilename(),buffer:await readFile(await result.path())}
  }
  const step=async(name,action)=>{
    try{await action();log('PASS',name)}
    catch(err){
      const problem=mode+' '+name+' '+serial(err.message)
      errors.push(problem);console.error('FAIL',problem)
    }
  }
  try {
    await goto('/')
    await wait(label('搜索查询'))
    await screen('home')
    await step('health + capability APIs',async()=>{
      for(const path of allowedGet){
        const data=await p.evaluate(async path=>{
          const response=await fetch(path,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store'})
          if(!response.ok)throw Error(path+' '+response.status)
          const raw=await response.json()
          const keys=['success','accounts','database','engine','organize','analysis','semantic','transcribe','mediaLimit']
          return Object.fromEntries(Object.entries(raw).filter(([key])=>keys.includes(key)))
        },path)
        if(path==='/api/health'){
          assert.equal(data.success,true)
          assert.ok(['mock','live'].includes(data.engine))
          for(const field of ['accounts','database'])assert.equal(typeof data[field],'boolean')
        }else if(path.includes('ingest')){
          assert.equal(typeof data.transcribe,'boolean')
          assert.equal(typeof data.organize,'boolean')
        }else {
          assert.equal(typeof data.analysis,'boolean')
          assert.equal(typeof data.semantic,'boolean')
        }
        log(path,JSON.stringify(data))
      }
      await b('双项对比').click()
      await label('搜索查询').fill('马斯克')
      await label('对比查询').fill('乔布斯')
      await b('交换顺序').click()
      await expect(label('搜索查询')).toHaveValue('乔布斯')
      await screen('compare')
    })
    await step('six graph views, shortest path, proof, revision, JSON',async()=>{
      await goto('/studio/atlas')
      await p.getByRole('button',{name:/载入 5 份示例/}).click()
      const graph=p.locator('.atlas-canvas')
      const edges=graph.locator('.atlas-line')
      await wait(b('苹果',graph))
      await b('局部').click()
      await b('2 层').click()
      await b('全局').click()
      await expect(graph.locator('.atlas-dot')).toHaveCount(14)
      await expect(edges).toHaveCount(16)
      const dump=JSON.parse((await download('导出图谱 JSON')).buffer.toString())
      assert.equal(dump.nodes.length,14)
      assert.equal(dump.edges.length,16)
      await b('聚类').click()
      await expect(p.locator('.atlas-sidebar')).toContainText('全部社群')
      await b('时间').click()
      await label('时间轴类型').selectOption('event')
      await label('图谱回放').press('Home')
      await expect(edges).toHaveCount(2)
      await b('因果').click()
      await expect(edges).toHaveCount(1)
      await label('隐藏推断和共现').check()
      await expect(edges).toHaveCount(0)
      await label('隐藏推断和共现').uncheck()
      await b('路径').click()
      await label('路径起点').fill('乔布斯')
      await label('路径终点').fill('iPhone')
      await expect(edges).toHaveCount(2)
      await expect(p.locator('.atlas-sidebar')).toContainText('最短路径经过 2 条关系')
      await b('乔布斯 · 共同创办 · 苹果',graph).locator('text').click()
      const cite=p.locator('.atlas-cite').first()
      await expect(cite.getByRole('link',{name:'关系来源'})).toHaveAttribute('href',/^https:\/\/news\.stanford\.edu\//)
      await b('编辑关系').click()
      await dialog().getByRole('textbox',{name:/依据/}).fill('测试资料依据')
      await b('保存关系').click()
      await expect(dialog()).toHaveCount(0)
      await expect(edges).toHaveCount(16)
      await screen('graph')
    })
    await step('research: deep, free, guided, challenge, branch, Markdown',async()=>{
      await goto('/studio/research')
      const input=label('研究问题')
      const steps=p.getByRole('navigation',{name:'研究路径'}).getByRole('button')
      await wait(input)
      await input.fill('苹果与iPhone的关系？')
      await b('深度研究').click()
      await b('开始研究').click()
      await expect(steps).toHaveCount(3)
      await b('回退一步').click()
      await expect(steps).toHaveCount(2)
      await b('创建分支').click()
      for(const [name,q,n] of [['自由探索','乔布斯',3],['智能拓展','苹果的历史',4],['反向验证','iPhone 5s 的销量',5]]){
        await input.fill(q)
        await b(name).click()
        await b('继续研究').click()
        await expect(steps).toHaveCount(n)
        await expect(p.locator('.rs-output')).toContainText(name)
      }
      const report=(await download('导出研究报告')).buffer.toString()
      for(const term of ['当前分支共 5 步','苹果与iPhone','乔布斯','https://','深度研究','智能拓展','反向验证','自由探索'])assert.ok(report.includes(term),term)
      await screen('research')
    })
    await step('note + original link + persistence + review',async()=>{
      await goto('/studio')
      await b('新建笔记').click()
      const title='上线回归临时笔记'
      await label('标题',dialog()).fill(title)
      await dialog().getByLabel('正文').fill('测试笔记核对数据口径。')
      await label('专题',dialog()).fill('临时研究')
      await b('添加来源').click()
      await label('来源标题',dialog()).fill('示例')
      await label('来源网址',dialog()).fill('https://example.org/test')
      await b('保存笔记').click()
      const note=p.getByRole('button',{name:new RegExp(title)})
      await wait(note)
      await p.reload()
      await note.click()
      await b('编辑').click()
      await dialog().getByLabel('正文').fill('测试笔记修订并核对。')
      await b('保存修改').click()
      await expect(note).toContainText('修订并核对')
      await note.click()
      await b('我已核对原文').click()
      await expect(dialog()).toContainText('上次复核于')
      await expect(dialog().getByRole('link',{name:/示例/})).toHaveAttribute('href','https://example.org/test')
      await b('关闭窗口').click()
      await screen('notes')
    })
    await step('DOCX, PDF, captions, text, Markdown, OCR, dedup',async()=>{
      await goto('/studio/import')
      const picker=label('选择导入文件')
      await picker.setInputFiles(uploads)
      const save=p.getByRole('button',{name:/全部存入（7）/})
      await expect(save).toBeEnabled({timeout:80000})
      const body=p.locator('.in-body')
      await expect(body).toHaveValue('苹果公司于2007年发布了 iPhone。')
      await expect(label('主体 1')).toHaveValue('苹果公司')
      await b('发布记录').click()
      await expect(body).toHaveValue(/Product history 2007/)
      await b('讲座').click()
      await expect(body).toHaveValue('[00:01] 测试字幕内容')
      await b('测试图').click()
      await expect(body).toHaveValue(/2007/)
      await save.click()
      await expect(p.locator('.in-message')).toContainText('已存入 6 份资料，跳过 1 份重复内容')
      await screen('import')
    })
    await step('weekly report + Markdown',async()=>{
      await goto('/studio/pulse')
      await b('知识周报').click()
      await expect(p.locator('.pulse-stats')).toContainText('新增资料')
      const report=(await download('导出周报')).buffer.toString()
      assert.ok(report.includes('上线回归临时笔记'))
      await b('保存周报').click()
      await expect(dialog()).toContainText('知识周报')
      await b('关闭窗口').click()
      await screen('report')
    })
    await step('JSON backup → clean browser restore + second export',async()=>{
      await b('数据与备份').click()
      const backup=await download('导出备份')
      const original=JSON.parse(backup.buffer.toString())
      assert.equal(original.format,'omnivision-personal')
      assert.equal(original.docs.length,13)
      assert.equal(original.sessions[0].data.steps.length,6)
      assert.ok(original.docs.some(d=>d.relations.some(r=>r.evidence==='测试资料依据')))
      await p.context().close()
      p=await makePage()
      await goto('/studio')
      await wait(p.getByRole('heading',{name:'从第一份资料开始'}))
      await b('数据与备份').click()
      await label('选择备份文件',dialog()).setInputFiles({...backup,mimeType:'application/json'})
      await b('确认合并').click()
      await expect(p.locator('.os-title')).toContainText('13 份资料')
      await p.reload()
      await b('数据与备份').click()
      const restored=JSON.parse((await download('导出备份')).buffer.toString())
      assert.deepEqual(restored.docs,original.docs)
      assert.deepEqual(restored.sessions,original.sessions)
      await b('关闭窗口').click()
      await goto('/studio/research')
      await wait(label('研究问题'))
      const records=p.getByRole('button',{name:/研究记录 ·/})
      if(await records.isVisible())await records.click()
      await p.locator('.rs-record button').first().click()
      await expect(p.getByRole('navigation',{name:'研究路径'}).getByRole('button')).toHaveCount(5)
    })
  } finally {
    await p.context().close()
    if(blocked.length||failed.length||pageErrors.length)errors.push(mode+' '+JSON.stringify({blocked,failed,pageErrors}))
    log('network + JS',JSON.stringify({blocked,failed,pageErrors}))
  }
}
;(async()=>{
  const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || 'chrome',headless:true})
  try{
    const uploads=await fixtures(browser)
    for(const mobile of [false,true])await run(browser,mobile,uploads).catch(e=>errors.push(serial(e)))
  } finally {await browser.close()}
  console.log('SKIP all API writes, external requests, subscriptions, login, real model and audio processing')
  console.log(errors.length?'FAILED '+JSON.stringify(errors):'PASS both desktop & mobile')
  if(errors.length)process.exitCode=1
})().catch(e=>{console.error(serial(e));process.exitCode=1})
