import type { TopicWatch } from '@prisma/client'
import { getDb } from '../db.js'
import { HOUR, recordCheck, watchSchema, type Watch } from '../../../shared/watch.js'
import { classifyIntent } from './riskGuard.js'
import { searchReferences } from './references.js'

export const unpack = (row:TopicWatch) => watchSchema.parse(JSON.parse(row.state)) as Watch
export function fields(state:Watch){
  return {state:JSON.stringify(state),paused:state.paused,nextCheck:new Date(state.nextCheck)}
}
export async function updateWatch(row:TopicWatch, state:Watch){
  const result=await getDb().topicWatch.updateMany({
    where:{id:row.id,userId:row.userId,revision:row.revision},
    data:{...fields(state),revision:{increment:1}},
  })
  return result.count>0
}
async function lookUp(topic:string) {
  const signal=AbortSignal.timeout(10000)
  const policy=await classifyIntent(topic,signal,true)
  if(policy.intent==='A')throw Error('不支持此查询')
  return searchReferences(topic,policy,signal)
}

// A short lease limits duplicate calls across workers. A pause, deletion or a newer edit wins against a late response.
export async function checkSaved(row:TopicWatch, fetchSources:(topic:string)=>Promise<unknown>=lookUp){
  const watch=unpack(row)
  if(!await updateWatch(row,{...watch,nextCheck:Date.now()+60000}))return false
  let state:Watch
  try {state=recordCheck(watch,await fetchSources(watch.topic))}
  catch {state={...watch,nextCheck:Date.now()+HOUR,error:'查询失败，已保留上次结果。稍后可重试。'}}
  return updateWatch({...row,revision:row.revision+1},state)
}
export async function checkDue(userId?:string){
  const rows=await getDb().topicWatch.findMany({
    where:{userId,paused:false,nextCheck:{lte:new Date()}},orderBy:{nextCheck:'asc'},take:userId?2:8,
  })
  let n=0
  for(let i=0;i<rows.length;i+=2) {
    const done=await Promise.allSettled(rows.slice(i,i+2).map(row=>checkSaved(row)))
    n+=done.filter(v=>v.status==='fulfilled'&&v.value).length
  }
  return n
}
