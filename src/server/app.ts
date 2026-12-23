import express, { type ErrorRequestHandler } from 'express'
import cors from 'cors'
import { databaseConfigured } from './db.js'
import { accountsConfigured, AuthError } from './services/authService.js'
import { modelUnavailable, refreshModelAvailability } from './services/modelAvailability.js'
import { hasLLM } from './services/llmEngine.js'
import authRoutes from './routes/auth.js'
import searchRoutes from './routes/search.js'
import clarifyRoutes from './routes/clarify.js'
import expandRoutes from './routes/expand.js'
import askRoutes from './routes/ask.js'
import compareRoutes from './routes/compare.js'
import libraryRoutes from './routes/library.js'
import graphRoutes from './routes/graph.js'
import exploreRoutes from './routes/explore.js'
import researchRoutes from './routes/research.js'
import ingestRoutes from './routes/ingest.js'
import watchRoutes from './routes/watch.js'
import folderRoutes from './routes/folders.js'

const app = express()
app.disable('x-powered-by')

const origins = (process.env.CORS_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean)
if (origins.length) app.use(cors({ origin: origins }))

app.use('/api', (_req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff')
  res.set('Cache-Control', 'no-store')
  next()
})
// Each serverless instance checks provider availability independently, even on direct API calls.
app.all([
  '/api/health', '/api/search', '/api/clarify', '/api/compare', '/api/expand', '/api/ask',
  '/api/ingest/capabilities', '/api/ingest/organize', '/api/research/capabilities', '/api/research/analyze',
  '/api/explore/sessions/:id/ask', '/api/library', '/api/folders/:id/generate-graph',
], (req, _res, next) => {
  if (req.method === 'POST' || req.path.endsWith('/health') || req.path.endsWith('/capabilities')) {
    refreshModelAvailability().then(() => next(), next)
  } else next()
})
app.use('/api/ingest', ingestRoutes)
app.use('/api/auth', express.json({ limit: '8kb' }))
app.use(express.json({ limit: '512kb' }))

// 不返回服务商、额度或密钥。数据库状态仅表示已配置。
app.get('/api/health', (_req, res) => {
  res.json({
    success: true,
    message: 'ok',
    engine: hasLLM() ? 'live' : 'mock',
    ...(modelUnavailable() && { modelUnavailable: true }),
    accounts: accountsConfigured,
    database: databaseConfigured,
  })
})

app.use('/api/research', researchRoutes)
app.use('/api/search', searchRoutes)
app.use('/api/clarify', clarifyRoutes)
app.use('/api/expand', expandRoutes)
app.use('/api/ask', askRoutes)
app.use('/api/compare', compareRoutes)

app.use(['/api/watch', '/api/auth', '/api/library', '/api/graph', '/api/explore', '/api/folders'], (_req, res, next) => {
  if (!accountsConfigured) {
    res.status(503).json({
      success: false,
      code: 'ACCOUNTS_DISABLED',
      error: '当前服务未启用账号和云端存储，仍可使用搜索功能。',
    })
    return
  }
  next()
})

app.use('/api/watch', watchRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/library', libraryRoutes)
app.use('/api/graph', graphRoutes)
app.use('/api/explore', exploreRoutes)
app.use('/api/folders', folderRoutes)

const handleError: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error)
  if (error instanceof AuthError) {
    res.status(error.status).json({ success: false, error: error.message })
    return
  }
  const messages: Record<number, string> = {
    400: '请求格式有误，请检查后重试',
    413: '请求内容过长，请缩短后重试',
    415: '不支持该请求编码',
  }
  if (messages[error?.status]) {
    res.status(error.status).json({ success: false, error: messages[error.status] })
    return
  }

  // 避免将内部数据库报错、查询参数或认证信息写入响应。
  console.error('[api]', req.method, req.path, error?.name, error?.code)
  res.status(503).json({ success: false, error: '服务暂时不可用，请稍后重试' })
}
app.use(handleError)
app.use((_req, res) => {
  res.status(404).json({ success: false, error: '接口不存在' })
})

export default app
