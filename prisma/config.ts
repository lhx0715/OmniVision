import 'dotenv/config'
import { defineConfig } from 'prisma/config'

// 使用 --config prisma/config.ts 时，路径相对于本文件。
export default defineConfig({
  schema: 'schema.prisma',
  migrations: { path: 'migrations' },
  datasource: { url: process.env.DATABASE_URL?.trim() },
})
