import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import dotenv from 'dotenv'

dotenv.config({ quiet: true })

const connectionString = process.env.DATABASE_URL?.trim()
const url = connectionString && URL.canParse(connectionString) ? new URL(connectionString) : null
export const databaseConfigured = !!url?.hostname && ['postgresql:', 'postgres:'].includes(url.protocol)

function createClient() {
  // 让适配器按需创建连接池，$disconnect 时也一并释放。
  const adapter = new PrismaPg({
    connectionString,
    max: 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 5_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  }, {
    onPoolError: () => console.warn('[db] 数据库空闲连接已断开，将按需重新连接'),
  })
  return new PrismaClient({ adapter })
}

declare global {
  var prisma: PrismaClient | undefined
}

// 未配置时禁止 pg 使用本机默认凭据或 PG* 环境变量尝试连接。
export const prisma = databaseConfigured ? globalThis.prisma ?? createClient() : null
if (process.env.NODE_ENV !== 'production' && prisma) globalThis.prisma = prisma

export function uuid(): string {
  return crypto.randomUUID()
}
