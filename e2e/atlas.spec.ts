import { expect, test } from '@playwright/test';

test('图谱支持跨资料寻路、按关系查证、编辑并持久保存，还可回放与拓展', async ({page}) => {
  page.on('pageerror', error => { throw error; });
  const requests:string[] = [];
  await page.route('**/api/search/references?*', async route => {
    requests.push(new URL(route.request().url()).searchParams.get('q') ?? '');
    await route.fulfill({json:{success:true,sources:[{
      title:'Apple Inc',url:'https://example.org/apple',snippet:'公司资料摘录',
    }]}});
  });
  const button = (name:string) => page.getByRole('button',{name,exact:true});
  const graph = page.locator('.atlas-canvas');
  const panel = page.locator('.atlas-sidebar');
  const sources = page.locator('.atlas-cite');
  const trace = async () => {
    await button('路径').click();
    await page.getByLabel('路径起点').fill('乔布斯');
    await page.getByLabel('路径终点').fill('iPhone');
    await expect(graph.locator('.atlas-line')).toHaveCount(2);
    await expect(panel).toContainText('最短路径经过 2 条关系');
    await graph.getByRole('button',{name:'乔布斯 · 共同创办 · 苹果'}).locator('text').click();
    await expect(sources.first()).toContainText('乔布斯与苹果的起点');
    await expect(sources.first().getByRole('link',{name:'关系来源'})).toHaveAttribute('href',/^https:\/\/news\.stanford\.edu\//);
  };
  await page.goto('/studio/atlas');
  await page.getByRole('button',{name:/载入 5 份示例/}).click();
  await expect(graph.getByRole('button',{name:'苹果',exact:true})).toBeVisible();
  await button('全局').click();
  await expect(graph.locator('.atlas-dot')).toHaveCount(14);
  await button('聚类').click();
  await expect(panel).toContainText('全部社群');
  await button('时间').click();
  await page.getByLabel('时间轴类型').selectOption('event');
  await page.getByLabel('图谱回放').press('Home');
  await expect(graph.locator('.atlas-line')).toHaveCount(2);
  await button('因果').click();
  await expect(graph.locator('.atlas-line')).toHaveCount(1);
  await page.getByLabel('隐藏推断和共现').check();
  await expect(graph.locator('.atlas-line')).toHaveCount(0);
  await page.getByLabel('隐藏推断和共现').uncheck();

  await trace();
  await button('编辑关系').click();
  await page.getByRole('dialog').getByRole('textbox',{name:/依据/}).fill('修订的资料依据');
  await button('保存关系').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(graph.locator('.atlas-line')).toHaveCount(16);
  await page.reload();
  await trace();
  await expect(sources.first()).toContainText('修订的资料依据');

  await button('全局').click();
  await graph.getByRole('button',{name:'苹果',exact:true}).locator('circle').last().dblclick();
  await expect(page.getByRole('dialog',{name:'拓展知识'})).toBeVisible();
  expect(requests).toEqual([]);
  await button('联网查找').click();
  await button('编辑并预览关系').click();
  expect(requests).toEqual(['苹果']);
  await page.getByPlaceholder('目标节点名称').fill('新资料');
  await button('确认入库').click();
  await expect(graph.getByRole('button',{name:'新资料',exact:true})).toBeVisible();
  const overflow = await page.locator('.ov-atlas').evaluate(el=>el.scrollWidth-el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
