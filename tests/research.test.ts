import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ancestry, appendStep, isStudy, type Step } from '../src/workbench/researchSchema'
import { blendSemantic, retrieve } from '../src/workbench/researchSearch'
import { studyQuestion, type Preferences } from '../src/workbench/researchEngine'
import { candidateDraft, newLinks } from '../src/workbench/researchInsights'
import { studyMarkdown } from '../src/workbench/researchReport'
import type { Doc } from '../src/workbench/types'

const doc = (text:string,id='1'):Doc => ({
  text,id, kind:'web',title:'产品报告 '+id,folder:'实验',sources:[{title:'原文',url:'https://example.org/'+id}],
  entities:['红杉科技','蓝海公司'], tags:[],relations:[],createdAt:1,updatedAt:1,pinned:false,originId:'',summary:'',
})
const docs = [
  doc('红杉科技投资了蓝海公司。红杉科技2024年营收为12亿元。'),
  doc('红杉科技2024年营收为16亿元。但红杉科技的业务风险仍然存在。','2'),
]
const prefs:Preferences = {web:false,analysis:false,semantic:false,depth:3,mode:'free'}
async function run(question:string,options:Partial<Preferences>={},source=docs,parent?:Step) {
  const steps:Step[]=[]
  await studyQuestion(question,source,parent,'',{...prefs,...options},new AbortController().signal,()=>{},async s=>{steps.push(s)})
  return steps
}

test('本地提问不外传内容，保留逐字引用和不同口径的数字，候选关系需另外确认', async t=>{
  const outbound = t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected request')})
  const [step]=await run('红杉科技的营收如何？')
  assert.equal(outbound.mock.callCount(),0)
  assert.ok(step.gaps.some(g=>g.includes('数值不同')))
  for (const s of step.evidence) assert.ok(docs.find(d=>d.id===s.docId)?.text.includes(s.excerpt))
  const p=step.proposals.find(p=>p.from==='红杉科技' && p.to==='蓝海公司')
  assert.ok(p)
  assert.equal(candidateDraft(p,step.evidence[p.source-1],'公司').relations[0].evidence,p.quote)
  assert.equal(docs[0].relations.length,0)
  assert.ok(step.leads.length)
  const [missing]=await run('银河系旋臂')
  assert.equal(missing.evidence.length,0)
  assert.ok(missing.gaps.length)
})
test('中文检索支持近义词、向量重排，否定句不作为正向关系',async()=>{
  const hits = await retrieve('营业收入','收入',[doc('营收达到百万元。')],false,false,new AbortController().signal)
  assert.ok(hits[0].relevant)
  assert.equal(blendSemantic(hits,[0.7])[0].evidence.excerpt,'营收达到百万元。')
  assert.throws(()=>blendSemantic(hits,[]))
  const [s]=await run('红杉科技',{mode:'challenge'},[doc('红杉科技没有收购蓝海公司。')])
  assert.ok(s.evidence[0].challenge)
  assert.ok(!newLinks(s.evidence,[]).some(p=>p.relation==='收购'))
})
test('自动多轮后回退分支，导出只包含当前分支，校验拒绝伪造引用和循环父节点',async()=>{
  const [a,b,c]=await run('红杉科技',{mode:'deep'})
  const initial=appendStep(appendStep(appendStep(null,a),b),c)
  const [fork]=await run('蓝海公司的组织结构？',{mode:'guided'},docs,a)
  const next=appendStep(initial,fork)
  assert.equal(next.steps.length,4)
  assert.deepEqual(ancestry(next).map(s=>s.id),[a.id,fork.id])
  const md=studyMarkdown(next)
  assert.ok(md.includes(fork.question) && md.includes('https://example.org/') && !md.includes(c.question))
  assert.equal(isStudy({...next,steps:[{...a,parent:fork.id}]}),false)
  assert.equal(isStudy({...next,steps:[{...a,findings:[{quote:'假引文',source:1,challenge:false,analysis:'内容'}]},fork]}),false)
  assert.equal(isStudy({...next,steps:[{...a,evidence:[{...a.evidence[0],url:'javascript:alert()'}]},fork]}),false)
})
test('中止深度研究时保留已完成的轮次',async()=>{
  let n=0
  const controller=new AbortController()
  await assert.rejects(studyQuestion('红杉科技',docs,undefined,'',{...prefs,mode:'deep'},controller.signal,
    ()=>{},async()=>{n++;controller.abort()}), {name:'AbortError'})
  assert.equal(n,1)
})
test('联网仅使用原始输入，外部来源分列，模型失败不影响本地结果',async t=>{
  const requests:string[]=[]
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    requests.push(decodeURIComponent(url))
    if(url.startsWith('/api/research/'))return new Response('',{status:503})
    return Response.json({sources:[{title:'资料',url:'https://example.org/legal',snippet:'公开摘要'}]})
  })
  const steps=await run('红杉科技',{mode:'deep',web:true,analysis:true,semantic:true})
  assert.ok(steps[0].evidence.some(e=>e.kind==='external'))
  assert.ok(steps[0].evidence.some(e=>e.kind==='local'))
  assert.ok(steps[0].warnings.length===2)
  assert.ok(requests.every(url=>!url.includes('蓝海公司')))
})
test('可选向量服务需同意，校验响应顺序与维度，不向独立向量地址泄露模型密钥',async t=>{
  Object.assign(process.env,{DATABASE_URL:'',LLM_API_KEY:'fixture-not-shared',EMBEDDING_MODEL:'fixture',EMBEDDING_BASE_URL:'https://other.example/v1',EMBEDDING_API_KEY:'',PGVECTOR_ENABLED:'false'})
  const api=await import('../src/server/services/studyAnalysis')
  assert.equal(api.studyCapabilities().semantic,false)
  process.env.EMBEDDING_API_KEY='fixture-public'
  assert.equal(api.studyCapabilities().semantic,true)
  const body={question:'测试',passages:['第一条','第二条']}
  assert.equal(api.semanticRequest.safeParse(body).success,false)
  const request=api.semanticRequest.parse({...body,consent:true})
  const fixture=[{index:1,embedding:[1,0]},{index:0,embedding:[1,0]},{index:2,embedding:[0,1]}]
  t.mock.method(globalThis,'fetch',async(_url:string,init:RequestInit)=>{
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-public')
    return Response.json({data:fixture})
  })
  const data=await api.semanticRank(request,new AbortController().signal)
  assert.deepEqual(data.scores,[1,0])
  fixture[1].embedding=[1,0,0]
  await assert.rejects(api.semanticRank(request,new AbortController().signal))
  const valid={source:1,quote:'第一条原文',analysis:'测试'}
  const checked=api.verifiedAnalysis({findings:[valid,{...valid,source:2}]},['第一条原文'])
  assert.equal(checked.findings.length,1)
  assert.throws(()=>api.verifiedAnalysis({findings:[valid]},['原文不存在']))
})

test('多文档时间交叉核对显示引用，含有相同指标的无关主题不参与比较', async()=>{
  const [step]=await run('红杉科技的发展历程',{},[
    doc('红杉科技成立于2016年。'),
    doc('2025年红杉科技推出新产品。','2'),
    {...doc('2004年，白杨集团发布新产品。','3'),entities:['白杨集团']},
  ])
  assert.ok(step.evidence.every(e=>e.docId!=='3'))
  const md=studyMarkdown(appendStep(null,step))
  assert.ok(md.includes('本地交叉核对') && md.includes('最早提到 2016 年') && md.includes('最晚提到 2025 年'))
})

test('长文跨分段匹配，英文缩略词不会误命中普通单词', async()=>{
  const [step] = await run('人工智能', {}, [
    {...doc('前'.repeat(358)+'人工智能发展现状。','boundary'),entities:[],tags:['示例']},
    {...doc('Many participants already paid the full fee.','noise'),entities:[]},
  ])
  assert.equal(step.evidence.length,1)
  assert.equal(step.evidence[0].docId,'boundary')
  assert.match(step.evidence[0].excerpt,/人工智能/)
  assert.equal(step.evidence[0].provenance,'示例摘记')
  assert.match(studyMarkdown(appendStep(null,step)),/示例摘记/)
})

test('向量重排不会附送无关笔记，零命中时不调用模型',async t=>{
  const sent:string[]=[]
  t.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit)=>{
    sent.push(String(init.body))
    return Response.json({scores:[0.9]})
  })
  const scope=[doc('超导材料的新进展。'),doc('与主题无关的私人笔记。','2')]
  const [step]=await run('超导材料',{semantic:true},scope)
  assert.equal(sent.length,1)
  assert.doesNotMatch(sent[0],/私人笔记/)
  assert.equal(step.evidence[0].docId,'1')
  await run('古典文学',{semantic:true,analysis:true},scope)
  assert.equal(sent.length,1)
})

test('公开资料单条链接异常不会连累其他来源，重复摘录不作独立佐证',async t=>{
  const sources=[
    {title:'协议相对地址',url:'https:site.test',snippet:'错误地址'},
    {title:'有凭据的地址',url:'https://a:b@example.org',snippet:'错误地址'},
    {title:'重复内容',url:'https://example.org/other',snippet:'红杉科技投资了蓝海公司。'},
    {title:'原始材料',url:'https://example.org/new',snippet:'红杉科技创办于2002年。'},
  ]
  t.mock.method(globalThis,'fetch',async()=>Response.json({sources}))
  const [step]=await run('红杉科技',{web:true},[doc('红杉科技投资了蓝海公司。')])
  assert.deepEqual(step.evidence.map(e=>e.url),['https://example.org/1','https://example.org/new'])
  const markdown = studyMarkdown(appendStep(null,step))
  assert.doesNotMatch(markdown,/错误地址|site\.test|:b@/)
})

test('拒绝伪造的分析引用，保留通过核对的其他模型条目',async t=>{
  const fixture = {source:1,analysis:'核对后保留',quote:'蓝海公司',challenge:false}
  const { verifiedAnalysis }=await import('../src/server/services/studyAnalysis')
  const result=verifiedAnalysis({findings:[{},fixture,{...fixture,quote:'不存在的内容'}]},['蓝海公司'])
  assert.deepEqual(result.findings,[fixture])
  t.mock.method(globalThis,'fetch',async()=>Response.json({findings:[{...fixture,source:88}],links:[],questions:['无依据后续问题']}))
  const [step]=await run('蓝海公司',{analysis:true})
  assert.equal(step.findings.length,0)
  assert.ok(step.warnings.some(w=>w.includes('模型分析')))
  assert.ok(!step.leads.some(l=>l.text.includes('无依据')))
})
