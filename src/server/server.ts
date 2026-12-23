// 本地服务入口。Vercel 使用 api/index.ts 直接导出 app。
import { checkDue } from './services/watchService.js'
import app from './app.js'
import { prisma } from './db.js'
import { accountsConfigured } from './services/authService.js'
import { hasLLM } from './services/llmEngine.js'

if (!process.env.VERCEL) {
  const port = Number(process.env.PORT || 3001)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT 必须是 1 到 65535 之间的整数')
  }

  const server = app.listen(port, () => {
    console.log(`OmniVision API http://localhost:${port} · ${hasLLM() ? '实时检索' : '内置示例'} · ${accountsConfigured ? '账号已配置' : '访客模式'}`)
    if (prisma && !accountsConfigured) {
      console.warn('[auth] 已配置数据库。如需启用账号，请设置至少 32 字节的随机 JWT_SECRET。')
    }
  })

  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error(err.code === 'EADDRINUSE' ? `端口 ${port} 已被占用，请停止旧进程或更换 PORT。` : err.message)
    process.exit(1)
  })

  const update = () => void checkDue().catch(()=>console.warn('[watch] 订阅检查失败，请确认已更新数据库表结构。'))
  const scheduler = accountsConfigured && process.env.WATCH_WORKER !== 'off' ? setInterval(update, 60_000) : null
  if (scheduler) { scheduler.unref(); update() }

  function shutdown() {
    if (scheduler) clearInterval(scheduler)
    // 等待进行中的 SSE 请求收尾，超时时关闭残留连接。
    const deadline = setTimeout(() => server.closeAllConnections(), 10_000)
    deadline.unref()
    server.close(async () => {
      clearTimeout(deadline)
      try {
        await prisma?.$disconnect()
      } finally {
        process.exit(0)
      }
    })
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}

export default app
