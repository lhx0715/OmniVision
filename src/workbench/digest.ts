import type {Doc} from './types'
import type {Watch} from '@shared/watch'
import {HOUR} from '@shared/watch'

export function needsReview(d:Doc, now=Date.now()){
  return !d.tags.includes('周报') && (d.sources.length>0 || d.kind==='report'||d.kind==='card')
    && now-(d.reviewedAt??d.createdAt)>=90*24*HOUR
}
function topics(d:Doc){return new Set([...d.entities,...d.relations.flatMap(r=>[r.from,r.to])])}
export function digest(docs:Doc[], watches:Watch[], offset=0, now=Date.now()) {
  // Calendar weeks, aligned to the reader's local Monday even over a daylight-saving change.
  const day = new Date(now)
  day.setHours(0,0,0,0)
  const from = day.setDate(day.getDate()-((day.getDay()+6)%7)-offset*7)
  const to = day.setDate(day.getDate()+7)
  const falls=(n:number)=>n>=from&&n<to
  const active=docs.filter(d=>!d.tags.includes('周报')&&d.createdAt<to)
  const added=active.filter(d=>falls(d.createdAt))
  const older=active.filter(d=>!falls(d.createdAt))
  const stale=older.filter(d=>needsReview(d,Math.min(to,now)))
    .sort((a,b)=>(a.reviewedAt??a.createdAt)-(b.reviewedAt??b.createdAt))
  const sources=watches.flatMap(w=>w.entries.filter(e=>falls(e.foundAt)).map(e=>({...e,topic:w.topic})))
    .sort((a,b)=>b.foundAt-a.foundAt).slice(0,500)
  const index = new Map<string, Doc[]>()
  for (const d of [...older,...added]) for (const key of topics(d)) {
    const row=index.get(key)??[]
    row.push(d)
    index.set(key,row)
  }
  const bridges=[...index].filter(([,ds])=>ds.length>=2&&ds.some(d=>falls(d.createdAt)))
    .sort((a,b)=>b[1].length-a[1].length).slice(0,8)
  const gaps=[...index].filter(([,ds])=>ds.length===1&&falls(ds[0].createdAt)).slice(0,6).map(([name])=>name)
  const title='知识周报 · '+new Date(from).toLocaleDateString('zh-CN')
  const clean=(s:string)=>s.replace(/[\r\n]/g,' ').replace(/([\\*<>#[\]_!|`])/g,'\\$1')
  const listing=(heading:string,rows:string[])=>rows.length?['## '+heading,...rows.map(x=>'- '+clean(x))]:[]
  const text=['# '+title, '根据目前保留的资料和订阅记录整理，时间按首次发现或最近变化计算。',
    '本周新增 '+added.length+' 份资料，发现 '+sources.length+' 条订阅变化。',
    ...listing('新资料',added.map(d=>d.title+' · '+(d.summary||d.text).slice(0,190))),
    ...listing('跨资料关联',bridges.map(([key,ds])=>key+' 出现在 '+ds.map(d=>d.title).join('、'))),
    ...listing('待补充证据',gaps.map(key=>'仅有一份资料涉及 '+key+'，可继续查找独立来源。')),
    ...listing('订阅变化',sources.map(s=>'「'+s.topic+'」'+(s.changed?'摘要更新':'发现资料')+' · '+s.title+' '+(s.snippet||'')+' '+s.url+
      (s.previous?'（上一次 · '+s.previous.title+' '+(s.previous.snippet||'')+'）':''))),
    ...listing('超过 90 天未复核',stale.map(d=>d.title)),
    ...listing('本周资料来源',[...new Set(added.flatMap(d=>d.sources.map(s=>s.url)))]),
  ].join('\n\n')
  return {title,from,to,text,sources,added,bridges,gaps,stale}
}
