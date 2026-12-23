import { Router } from 'express'
import { z } from 'zod'
import { newWatch, subscribeSchema } from '../../../shared/watch.js'
import { getDb, uuid } from '../db.js'
import { authenticated } from '../services/authService.js'
import { checkDue, checkSaved, fields, unpack, updateWatch } from '../services/watchService.js'

const router=Router()

router.get('/scheduled',async(req,res,next)=>{
  const key=process.env.CRON_SECRET?.trim()
  if(!key || key.length<32 || req.headers.authorization!=='Bearer '+key){res.sendStatus(401);return}
  try{res.json({success:true,checked:await checkDue()})}catch(error){next(error)}
})

router.get('/',authenticated(async(_req,res,userId)=>{
  const rows=await getDb().topicWatch.findMany({where:{userId}})
  res.json({success:true,watches:rows.map(unpack)})
}))

router.post('/',authenticated(async(req,res,userId)=>{
  const input=subscribeSchema.safeParse(req.body)
  if(!input.success){res.status(400).json({error:'请填写 1 到 160 字的订阅主题和周期。'});return}
  const {topic,hours}=input.data
  if(await getDb().topicWatch.count({where:{userId}})>=30){res.status(409).json({error:'已达 30 条云端订阅上限。'});return}
  const watch=newWatch(uuid(),topic,hours)
  try{
    const row=await getDb().topicWatch.create({data:{id:watch.id,topic,userId,...fields(watch)}})
    await checkSaved(row)
    res.json({success:true})
  }catch(error){
    if((error as {code:string}).code!=='P2002')throw error
    res.status(409).json({error:'该主题已订阅。'})
  }
}))

// Serverless deployments may only run one cron per day. Catch up for the signed-in user.
router.post('/due',authenticated(async(_req,res,userId)=>{
  res.json({success:true,checked:await checkDue(userId)})
}))

const action=z.enum(['refresh','pause','resume','read','delete'])
router.post('/:id',authenticated(async(req,res,userId)=>{
  const cmd=action.safeParse(req.body?.action)
  if(!cmd.success){res.status(400).json({error:'无效的订阅操作'});return}
  const where={id:req.params.id,userId}
  const row=await getDb().topicWatch.findFirst({where})
  if(!row){res.status(404).json({error:'未找到订阅。'});return}
  const state=unpack(row)
  if(cmd.data==='delete'){
    await getDb().topicWatch.deleteMany({where})
    res.json({success:true});return
  }
  let ok:boolean
  if(cmd.data==='refresh')ok=await checkSaved(row)
  else{
    if(cmd.data==='read')state.lastRead=Date.now()
    else{ state.paused=cmd.data==='pause';if(!state.paused)state.nextCheck=0 }
    ok=await updateWatch(row,state)
  }
  if(!ok){res.status(409).json({error:'订阅正在更新，请稍后刷新。'});return}
  res.json({success:true})
}))

export default router
