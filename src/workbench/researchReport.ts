import { ancestry, modeNames, studyUrl, type Study } from './researchSchema'
import { crossReference } from './researchInsights'

function md(s:string) {
  return s.replace(/[\n\r]+/g,' ').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/([\\*_[\]{}#|!`~])/g, '\\$1')
}
function source(name:string, url?:string) {
  if (!url || !studyUrl(url)) return md(name)
  const href = new URL(url).href.replace(/\(/g,'%28').replace(/\)/g,'%29')
  return '[' + md(name) + '](' + href + ')'
}

/** Export only the selected branch, including the exact excerpts that survived a later source edit. */
export function studyMarkdown(study:Study):string {
  const path = ancestry(study)
  const out = ['# ' + md(study.title),'','OmniVision · 研究记录 · 当前分支共 ' + path.length + ' 步','',
    '引文编号在每一步内独立计算。个人资料保留提问时的原文快照，推断和候选关系需要另行核实。','']
  for (const [n,step] of path.entries()) {
    out.push('## ' + (n+1) + '. ' + md(step.question),'',modeNames[step.mode] + ' · ' + new Date(step.at).toLocaleString('zh-CN')
      + ' · ' + step.methods.map(md).join(' / '),'')
    if (!step.evidence.length) out.push('本轮没有找到可引用的材料。','')
    for (const local of [true,false]) {
      const rows = step.evidence.flatMap((e,i) => (e.kind==='local') === local ? [
        '- [' + (i+1) + '] ' + source(e.title,e.url) + (e.provenance?' · '+e.provenance:'') + (e.challenge?' · 需核对反例与局限':''),
        '  > ' + md(e.excerpt),'',
      ] : [])
      if (rows.length) out.push(local?'### 已有知识':'### 外部资料','',...rows)
    }
    const cross = crossReference(step)
    if (cross) out.push('### 推理分析 · 本地交叉核对','',md(cross.text)+' '+cross.refs.map(n=>'['+n+']').join(' '),'')
    if (step.findings.length) {
      out.push('### 推理分析 · 模型生成','')
      for (const f of step.findings) out.push('- ' + (f.challenge?'反向分析 · ':'') + md(f.analysis) + ' [' + f.source + ']', '  > ' + md(f.quote), '')
      out.push('')
    }
    if (step.proposals.length) {
      out.push('### 候选关系 · 有待核对','')
      for (const p of step.proposals) out.push('- ' + [p.from,p.relation,p.to].map(md).join(' → ') + ' [' + p.source + ']')
      out.push('')
    }
    if (step.gaps.length) out.push('### 知识缺口与核对事项','',...step.gaps.map(g=>'- ' + md(g)),'')
    if (step.warnings.length) out.push(...step.warnings.map(w=>'> ' + md(w)),'')
  }
  const next = path.at(-1)?.leads ?? []
  if (next.length) out.push('## 后续调查','',...next.map(l=>'- ' + md(l.text)),'')
  return out.join('\n')
}
