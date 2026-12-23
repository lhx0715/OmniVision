import { Router } from 'express'
import { querySchema } from '../services/eventStream.js'
import { getClarifyOptions } from '../services/intentRouter.js'
import { hasLLM } from '../services/llmEngine.js'
import { demoOptions } from '../services/mockEngine.js'

const router = Router()
router.post('/', (req, res) => {
  const query = querySchema.safeParse(req.body?.query)
  if (!query.success) {
    res.status(400).json({ success: false, error: '请输入 1 至 200 字的主题。' })
    return
  }
  const options = hasLLM() ? getClarifyOptions(query.data) : demoOptions(query.data)
  res.json({ options })
})

export default router
