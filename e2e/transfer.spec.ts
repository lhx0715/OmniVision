import {expect,test} from '@playwright/test'

test.beforeEach(({page})=>{
  page.on('pageerror',error=>{throw error})
})

test('双主题报告收藏后可回看双方正文和外部来源，刷新后保留',async({page})=>{
  await page.goto('/')
  await page.getByRole('button',{name:'马斯克 vs 乔布斯'}).click()
  await page.getByRole('button',{name:'收藏报告'}).click()
  await page.getByRole('link',{name:'查看收藏'}).click()
  await expect(page.getByRole('dialog')).toContainText('本地历史示例')
  await page.reload()
  const doc=page.getByRole('dialog')
  for(const word of ['马斯克 vs 乔布斯','特斯拉','iTunes'])await expect(doc).toContainText(word)
  await expect(doc.getByRole('link').first()).toHaveAttribute('href',/^https:/)
  await doc.getByRole('button',{name:'图谱定位'}).click()
  await expect(page.locator('.atlas-dot').first()).toBeVisible()
})

test('收藏公开资料保留原文链接和摘要', async({page})=>{
  await page.route('**/api/search/references?*',route=>route.fulfill({json:{success:true,sources:[
    {title:'苏轼',url:'https://example.org/item',source:'wikipedia',snippet:'北宋文学家'},
  ]}}))
  await page.goto('/')
  await page.getByLabel('搜索查询').fill('苏轼')
  await page.getByLabel('搜索查询').press('Enter')
  await page.getByRole('button',{name:'联网查资料'}).click()
  await page.getByRole('button',{name:'收藏摘要'}).click()
  await page.getByRole('link',{name:'查看收藏'}).click()
  await expect(page.getByRole('dialog')).toContainText('北宋文学家')
  await expect(page.getByRole('dialog').getByRole('link')).toHaveAttribute('href','https://example.org/item')
  await page.getByRole('button',{name:'我已核对原文'}).click()
  await expect(page.getByRole('dialog')).toContainText('上次复核于')
  await page.getByRole('button',{name:'跟踪主题'}).click()
  await expect(page.getByLabel('订阅主题')).toHaveValue('苏轼')
  await expect(page.getByRole('article')).toHaveCount(0)
})

test('从云端探索挑选关系，只转入勾选的推断和本步来源',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('omnivision_token','test'))
  await page.route('**/api/auth/me',r=>r.fulfill({json:{success:true,user:{id:'u',email:'user@example.org',displayName:'访客'}}}))
  await page.route('**/api/explore/sessions/s1',r=>r.fulfill({json:{
    success:true,session:{id:'s1',seedLabel:'苹果',title:'产品史',stepCount:1,nodeCount:3,status:'active'},
    nodes:['苹果','耳机','手机'].map((label,i)=>({id:'n'+i,label,createdByStep:i?1:0,x:null,y:null,entityType:'ITEM'})),
    edges:[1,2].map(i=>({id:'e'+i,fromNodeId:'n0',toNodeId:'n'+i,createdByStep:1,relation:'推出'})),
    steps:[{id:'step1',stepIndex:1,question:'苹果的产品',targetLabel:'苹果',answerSummary:'产品摘记',addedNodeIds:['n1','n2'],
      addedEdgeIds:['e1','e2'],sources:[{title:'参考原文',url:'https://example.org/note'}]}],
  }}))
  await page.goto('/explore?sessionId=s1')
  await page.getByRole('button',{name:'转入本机知识库'}).click()
  const dialog=page.getByRole('dialog')
  await dialog.getByLabel('保留 苹果 到 耳机').uncheck()
  await dialog.getByLabel('关系 2').fill('发布')
  await dialog.getByRole('button',{name:'保存本步与 1 条关系'}).click()
  await dialog.getByRole('link',{name:'查看资料'}).click()
  await expect(dialog).toContainText('苹果 → 发布 → 手机')
  await expect(dialog).not.toContainText('耳机')
  await expect(dialog.getByRole('link',{name:'参考原文'})).toHaveAttribute('href','https://example.org/note')
  await dialog.getByRole('button',{name:'编辑'}).click()
  await expect(dialog).toContainText('待核实')
})
