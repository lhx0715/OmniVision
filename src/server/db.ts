import { prisma } from './prisma.js'

export { prisma, uuid, databaseConfigured } from './prisma.js'

export function getDb() {
  if (!prisma) throw new Error('服务端尚未配置 PostgreSQL 数据库')
  return prisma
}
