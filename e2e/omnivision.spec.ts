import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', error => { throw error; });
  await page.goto('/');
  await expect(page.getByRole('button', {name:'演示模式'})).toBeVisible();
});

test('首页、消歧、趋势原始数据、参考来源与档案清理', async ({ page }) => {
  const q = page.getByLabel('搜索查询');
  await page.keyboard.press('/');
  await expect(q).toBeFocused();
  await q.fill('苹果');
  await q.press('Enter');
  await page.getByRole('button', {name:/iPhone/}).click();
  await expect(page.getByRole('article')).toHaveCount(6);
  await expect(page.getByLabel('搜索查询')).toHaveValue('iPhone');
  await page.getByRole('button', {name:/参考来源/}).click();
  await expect(page.getByRole('region',{name:'参考来源列表'}).getByRole('link').first()).toHaveAttribute('href', /^https:/);
  await page.getByText('查看原始数据').click();
  await expect(page.getByRole('table')).toContainText('2013');
  await page.getByRole('button', {name:'首页', exact:true}).click();
  await page.getByLabel('打开情报档案库').click();
  await page.getByLabel('搜索档案').fill('iph');
  await page.getByRole('dialog').getByRole('button', {name:/^iPhone/}).click();
  await expect(page.getByText(/本次会话快照/)).toBeVisible();
  await page.getByLabel('打开情报档案库').click();
  await page.getByLabel('删除档案 iPhone').click();
  await expect(page.getByText(/完成首次检索/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('[data-card-type]')).toHaveCount(6);
});

test('双主题并排，导出包含双方、对比摘要与来源，刷新后可从档案重开', async ({page}) => {
  await page.getByRole('button', {name:'双项对比'}).click();
  await page.getByLabel('搜索查询').fill('马斯克');
  await page.getByLabel('对比查询').fill('乔布斯');
  await page.getByRole('button', {name:'交换顺序'}).click();
  await expect(page.getByLabel('搜索查询')).toHaveValue('乔布斯');
  await expect(page.getByLabel('对比查询')).toHaveValue('马斯克');
  await page.getByLabel('提交搜索').click();
  await expect(page.getByText('对比摘要')).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(12);
  await expect(page.getByRole('button', {name:/参考来源/})).toHaveCount(2);
  for (const format of ['Markdown','HTML']) {
    await page.getByRole('button', {name:'导出报告'}).click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', {name: new RegExp('下载 ' + format)}).click();
    const file = await downloading;
    const text = await readFile(await file.path(), 'utf8');
    for (const phrase of ['乔布斯 vs 马斯克', '对比摘要', '趋势分析', '特斯拉', 'iTunes', 'https://', '本地历史示例']) {
      expect(text).toContain(phrase);
    }
  }
  expect(await page.locator('main').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.reload();
  await page.getByLabel('打开情报档案库').click();
  await page.getByRole('dialog').getByRole('button', {name:/^乔布斯 vs 马斯克/}).click();
  await expect(page.getByRole('article')).toHaveCount(12);
});

test('未知词不冒充真实结果，公开资料仅在用户选择后检索', async ({page}) => {
  const searches: string[] = [];
  await page.route('**/api/search/references?*', async route => {
    searches.push(new URL(route.request().url()).searchParams.get('q') ?? '');
    await route.fulfill({ json: {success:true, sources:[
      {title:'苏轼', url:'https://zh.wikipedia.org/wiki/苏轼', source:'wikipedia', snippet:'北宋文学家'},
    ]}});
  });
  await page.getByLabel('搜索查询').fill('苏轼');
  await page.getByLabel('搜索查询').press('Enter');
  await expect(page.getByRole('alert')).toContainText('本地示例');
  expect(searches).toEqual([]);
  await page.getByRole('button', {name:'联网查资料'}).click();
  await expect(page.getByRole('link', {name:/北宋文学家/})).toBeVisible();
  expect(searches).toEqual(['苏轼']);
  await page.getByRole('button', {name:'全景检索'}).click();
  await page.getByLabel('检索马斯克').click();
  await expect(page.getByRole('article')).toHaveCount(6);
});

test('通用消歧保留原词，卡片和筛选器按已有资料展示', async ({page}) => {
  const queries: string[] = [];
  await page.route('**/api/search', async route => {
    const { query, entityType } = route.request().postDataJSON();
    queries.push(query);
    const events = entityType ? [
      { engine: 'live' },
      { cardType: 'verdict', payload: {title: '苏轼', subtitle: '北宋文学家', tags: []} },
      { cardType: 'timeline', payload: {events:[{year: '1082', title: '作《赤壁赋》'}]} },
      { cardType: 'darkside', payload: {controversies:[{title: '史料', detail: '版本存在差异', severity: 'low'}]} },
      { done: true, entityType },
    ] : [{ needsClarify: true, options: [{label: '一位人物', entityType: 'HUMAN'}, {label:'一个事件', entityType:'EVENT'}] }];
    await route.fulfill({contentType:'text/event-stream', body:events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join('')});
  });
  const search = page.getByLabel('搜索查询');
  await search.fill('苏轼');
  await search.press('Enter');
  await page.getByRole('button', {name:/一位人物/}).click();
  await expect(page.getByRole('article')).toHaveCount(3);
  expect(queries).toEqual(['苏轼','苏轼']);
  await expect(search).toHaveValue('苏轼');
  const modes = page.getByRole('group', {name:'信息视角切换'});
  await expect(modes.getByRole('button', {name:'关系'})).toHaveCount(0);
  await modes.getByRole('button', {name:'数据'}).click();
  await expect(page.getByRole('article')).toHaveCount(2);
  await page.getByRole('button', {name:/赤壁赋/}).click();
  await expect(page.getByRole('button', {name:/全景概览/})).toBeVisible();
  await expect(page.getByRole('button', {name:/争议与局限/})).toHaveCount(0);
});

test('图谱节点可检索、展开来源并返回原节点', async ({page}) => {
  await page.route('**/api/auth/me', route => route.fulfill({json:{
    success:true, user:{id:'fixture', email:'graph@example.org', displayName:'测试用户'},
  }}));
  await page.route('**/api/graph', route => route.fulfill({json:{
    success:true, nodes:[{id:'1', label:'iPhone', entityType:null, isRoot:true, degree:0, cardIds:['fixture-card']}], edges:[],
  }}));
  await page.route('**/api/library?ids=fixture-card',route=>route.fulfill({json:{success:true,items:[{
    id:'fixture-card',entityName:'iPhone',sourceQuery:'iPhone',cardType:'verdict',cardPayload:{title:'一份云端收藏',tags:[]},
    sources:[{title:'原始页面',url:'https://example.org/article'}], savedAt:'2024-01-01',
  }]}}));
  await page.evaluate(() => localStorage.setItem('omnivision_token', 'local-test-fixture'));
  await page.goto('/graph');
  const field = page.getByLabel('搜索图谱节点');
  await field.fill('iPhone');
  await field.press('Enter');
  const button = page.getByRole('button', {name:'深度情报检索'});
  await button.click();
  const dialog = page.getByRole('dialog', {name:'节点检索详情'});
  await expect(dialog.getByRole('article')).toHaveCount(6);
  await expect(dialog.getByText(/本地示例/)).toBeVisible();
  await dialog.getByText(/参考来源/).click();
  await expect(dialog.getByRole('link').first()).toHaveAttribute('href', /^https:/);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeVisible();
  await page.getByRole('button',{name:/查看来源卡片/}).click();
  await page.getByRole('button',{name:/iPhone · 全景概览/}).click();
  const card=page.getByRole('dialog',{name:/档案回看/});
  await expect(card.getByRole('link',{name:/原始页面/})).toHaveAttribute('href','https://example.org/article');
  await card.getByRole('button',{name:'复制到本机'}).click();
  await card.getByRole('link',{name:'查看收藏'}).click();
  await expect(page.getByRole('dialog')).toContainText('一份云端收藏');
});

test('模型不可用时说明公开资料入口，恢复后刷新切回联网检索', async ({page}) => {
  let unavailable = true;
  await page.route('**/api/health', route => route.fulfill({json: {
    success: true, engine: unavailable ? 'mock' : 'live', accounts: false, modelUnavailable: unavailable,
  }}));
  await page.reload();
  await expect(page.getByText(/模型暂不可用，仍可检索和对比示例/)).toBeVisible();
  await expect(page.getByRole('button', {name:'公开资料',exact:true})).toBeVisible();
  unavailable = false;
  await page.reload();
  await expect(page.getByRole('button', {name:'联网检索',exact:true})).toBeVisible();
  await expect(page.getByText(/模型暂不可用，仍可检索和对比示例/)).toHaveCount(0);
});
