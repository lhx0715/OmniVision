import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { Server } from 'node:http'
import express from 'express'
import router from '../src/server/routes/ingest.js'
import { articleContent, articleUrl, githubReadme, publicAddress } from '../src/server/services/ingestWeb.js'
import { analyze, draftTitle, subtitleText, termsFromInput } from '../src/workbench/ingestText.js'
import { readFile } from '../src/workbench/ingestFiles.js'

let server: Server
let endpoint: string
const client = fetch
before(async () => {
  process.env.TRANSCRIPTION_BASE_URL = ''
  process.env.LLM_API_KEY = ''
  const app = express()
  app.use('/ingest', router)
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  endpoint = 'http://127.0.0.1:' + addr.port + '/ingest/'
})
after(() => server.close())

test('网页导入拒绝非公网地址、隐式凭证和非默认端口', () => {
  for (const url of [
    'file:///etc', 'http://localhost', 'http://2130706433', 'https://127.0.0.1',
    'http://[::1]', 'https://[::ffff:127.0.0.1]', 'https://example.org:9100/report', 'http://x@host.org',
    'http://10.0.0.1', 'http://169.254.169.254', 'https://192.168.0.1', 'https://198.18.0.1/',
  ]) assert.throws(() => articleUrl(url), /公开/, url)
  assert.equal(publicAddress('100.64.0.1'), false)
  assert.equal(publicAddress('8.8.8.8'), true)
  const github = articleUrl('https://github.com/lhx0715/OmniVision.git#readme')
  assert.equal(githubReadme(github)?.href, 'https://raw.githubusercontent.com/lhx0715/OmniVision/HEAD/README.md')
  assert.equal(githubReadme(new URL('https://github.com/lhx0715/OmniVision/issues')),null)
})

test('网页只提取可读正文与标题，不保留脚本、样式和导航', () => {
  const article = articleContent('<html><head><title>月球探测</title></head><body><nav>菜单</nav>' +
    '<article><p>嫦娥六号首次实现月球背面采样返回。</p><script>alert(123)</script><style>body{opacity:0}</style></article></body></html>',
  'text/html', 'example.org')
  assert.match(article.title, /月球探测/)
  assert.match(article.text, /月球背面/)
  assert.doesNotMatch(article.text, /菜单|123|opacity/)
})

test('本地摘要和关系保留原文证据及时间，忽略否定和猜测', () => {
  const text = '苹果公司于2007年发布了 iPhone。苹果公司未收购华为。特斯拉可能推出机器人。'
  const data = analyze('苹果公司', text, [])
  assert.equal(data.relations.length, 1)
  const r = data.relations[0]
  assert.equal(r.from, '苹果公司')
  assert.equal(r.relation, '发布')
  assert.equal(r.to, 'iPhone')
  assert.equal(r.date, '2007')
  assert.ok(text.includes(r.evidence))
  assert.ok(r.inferred)
  assert.ok(data.entities.includes('iPhone'))
  assert.equal(data.folder, '商业与经济')
  assert.ok(data.summary.includes('iPhone'))
  assert.deepEqual(termsFromInput('人工智能，工程; 工程、算法'), ['人工智能','工程','算法'])
  assert.equal(draftTitle('', '## 我的笔记\n研究过程'), '我的笔记')
})

test('SRT / VTT 提取保留时间、过滤样式和相邻重复文本', async () => {
  assert.equal(subtitleText('WEBVTT\n\nSTYLE\n::cue { color: red; }\n\n00:01.000 --> 00:02.000\n<b>第一节</b>'), '[00:01] 第一节')
  const file = new File(['1\r\n00:00:02,630 --> 00:00:05,020\r\n第二节\r\n\r\n2\r\n00:00:04,200 --> 00:00:06,120\r\n第二节'], 'course.SRT')
  const options = { transcribe:false, mediaLimit:24, signal:new AbortController().signal, progress:() => {} }
  assert.equal(await readFile(file, options), '[00:00:02] 第二节')
  await assert.rejects(readFile(new File(['audio'], 'audio.mp3'), options), /转录/)
  await assert.rejects(readFile(new File(['word'], 'word.doc'), options), /DOCX/)
})

test('转录和模型整理要求显式同意，模型建议须引用确实存在的原句', async t => {
  process.env.TRANSCRIPTION_BASE_URL = 'https://transcribe.example/v1'
  process.env.LLM_BASE_URL = 'https://model.example/v1'
  process.env.LLM_API_KEY = 'fixture'
  const text = '苹果发布了 iPhone。'
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init:RequestInit) => {
    requests.push(url)
    if (url.endsWith('/audio/transcriptions')) {
      assert.ok(init.body instanceof FormData)
      assert.equal((init.body.get('file') as File).name, 'recording.wav')
      return Response.json({text:'听写结果'})
    }
    return Response.json({choices:[{message:{content:JSON.stringify({
      summary:text, folder:'科技', tags:['手机'], entities:['苹果','iPhone','其他'],
      relations:[
        {from:'苹果', to:'iPhone', relation:'发布', evidence:text},
        {from:'苹果', to:'iPhone', relation:'制造', evidence:'其他文本'},
      ],
    })}}]})
  })
  const audio = { method:'POST', body:Buffer.from('fixture'), headers:{'Content-Type':'application/octet-stream'} }
  const postJson = (consent: boolean) => client(endpoint + 'organize', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({text, title:'资料', consent}),
  })
  assert.equal((await client(endpoint + 'transcribe?ext=wav',audio)).status,400)
  assert.equal((await postJson(false)).status,400)
  assert.equal(requests.length,0)
  const transcript = await client(endpoint + 'transcribe?ext=wav', {...audio, headers:{...audio.headers, 'X-Transcribe-Consent':'yes'}})
  assert.equal((await transcript.json()).text,'听写结果')
  const result = await (await postJson(true)).json()
  assert.deepEqual(result.entities,['苹果','iPhone'])
  assert.deepEqual(result.relations,[{from:'苹果', to:'iPhone',relation:'发布', evidence:text, inferred:true}])
  assert.equal(requests.length,2)
})
