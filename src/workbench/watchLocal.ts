import { HOUR, recordCheck, type Watch } from '@shared/watch'
import { db } from './db'

export async function refreshWatch(id:string, manual=false) {
  const now=Date.now()
  const lease=now+60000
  const watch=await db.transaction('rw',db.watches,async()=>{
    const old=await db.watches.get(id)
    if (!old || (!manual && (old.paused || old.nextCheck>now)))return
    await db.watches.update(id,{nextCheck:lease})
    return old
  })
  if (!watch)return
  let next:Watch
  try{
    const res=await fetch('/api/search/references?'+new URLSearchParams({q:watch.topic}), {signal:AbortSignal.timeout(15000)})
    if(!res.ok)throw Error()
    next=recordCheck(watch,(await res.json()).sources)
  } catch {next={...watch,error:'未能获取资料，保留上次结果。一小时后重试。',nextCheck:Date.now()+HOUR}}
  await db.transaction('rw',db.watches,async()=>{
    const current=await db.watches.get(id)
    if(!current||current.nextCheck!==lease||current.paused!==watch.paused)return
    await db.watches.put({...next,lastRead:current.lastRead})
  })
}

export async function runLocalWatches(){
  if(navigator.onLine===false)return
  const due=await db.watches.where('nextCheck').belowOrEqual(Date.now()).and(w=>!w.paused).limit(8).toArray()
  for(let i=0;i<due.length;i+=2)await Promise.all(due.slice(i,i+2).map(w=>refreshWatch(w.id)))
}
export function startChecking(){
  const check=()=>void runLocalWatches().catch(()=>undefined)
  check()
  window.addEventListener('online',check)
  const timer=window.setInterval(check,60000)
  return ()=>{clearInterval(timer);window.removeEventListener('online',check)}
}
