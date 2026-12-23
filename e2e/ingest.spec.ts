import { test, expect } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

test('批量提取 Word、PDF、字幕及笔记，保存后可回看且重复文件只保留一份', async ({page, context}) => {
  const pdfPage = await context.newPage()
  await pdfPage.setContent('<main style="font:24px sans-serif">Product history 2007</main>')
  const pdf = await pdfPage.pdf()
  await pdfPage.close()
  const text = '苹果公司于2007年发布了 iPhone。'
  const docx = Buffer.from(zipSync({
    'word/document.xml':strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`),
  }))
  const sent: string[] = []
  page.on('request', req => { if (req.method() === 'POST') sent.push(req.url()) })
  await page.goto('/studio/import')
  const upload = page.getByLabel('选择导入文件')
  const plain = {name:'课堂笔记.txt', mimeType:'text/plain',buffer:Buffer.from('本周课后阅读涵盖第一代智能手机和消费电子的发展历程。')}
  await upload.setInputFiles([
    {name:'产品发布.docx', mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer:docx},
    {name:'发布记录.pdf', mimeType:'application/pdf', buffer:pdf},
    {name:'讲座.vtt', mimeType:'text/vtt', buffer:Buffer.from('WEBVTT\n\n00:01.000 --> 00:04.000\n字幕内容')},
    plain, {...plain,name:'相同笔记.txt'},
  ])
  const save = page.getByRole('button', {name:/全部存入（5）/})
  await expect(save).toBeEnabled({timeout:15000})
  await expect(page.locator('.in-body')).toHaveValue(text)
  await expect(page.getByLabel('主体 1')).toHaveValue('苹果公司')
  await expect(page.getByLabel('客体 1')).toHaveValue('iPhone')
  await page.getByRole('button', {name:'发布记录', exact:true}).click()
  await expect(page.locator('.in-body')).toHaveValue(/Product history 2007/)
  await page.getByRole('button', {name:'讲座', exact:true}).click()
  await expect(page.locator('.in-body')).toHaveValue('[00:01] 字幕内容')
  await save.click()
  await expect(page.locator('.in-message')).toContainText('已存入 4 份资料，跳过 1 份重复内容')
  expect(sent).toEqual([])
  await page.reload()
  await upload.setInputFiles(plain)
  await expect(page.getByText(/已有相同正文/)).toBeVisible()
  await expect(page.getByRole('button', {name:'存入知识库'})).toBeDisabled()
  await page.goto('/studio')
  await expect(page.getByRole('heading', {name:'课堂笔记'})).toBeVisible()
  await expect(page.getByText('共 4 份',{exact:true})).toBeVisible()
})
