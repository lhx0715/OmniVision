import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import type { Request, Response, RequestHandler } from 'express'
import { databaseConfigured, getDb } from '../db.js'

const secret = process.env.JWT_SECRET?.trim() ?? ''
export const accountsConfigured = databaseConfigured && Buffer.byteLength(secret) >= 32

export interface AuthUser {
  id: string
  email: string
  displayName: string | null
}

interface JwtPayload {
  userId: string
  email: string
}

export class AuthError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

function createSession({ id, email, displayName }: AuthUser) {
  const token = jwt.sign({ userId: id, email }, secret, { algorithm: 'HS256', expiresIn: '7d' })
  return { user: { id, email, displayName }, token }
}

export async function registerUser(email: string, password: string, displayName?: string) {
  if (!accountsConfigured) throw new AuthError(503, '服务端尚未启用账号功能')
  if (password.length < 6) throw new AuthError(400, '密码长度至少 6 位')
  if (bcrypt.truncates(password)) throw new AuthError(400, '密码过长，请控制在 72 个 UTF-8 字节以内')

  const passwordHash = await bcrypt.hash(password, 10)
  try {
    const user = await getDb().user.create({
      data: {
        email: email.trim().toLowerCase(),
        passwordHash,
        displayName: displayName?.trim() || null,
      },
    })
    return createSession(user)
  } catch (error) {
    // 用数据库唯一约束处理同一邮箱的并发注册。
    if ((error as { code?: string }).code === 'P2002') throw new AuthError(409, '该邮箱已注册')
    throw error
  }
}

export async function loginUser(email: string, password: string) {
  if (!accountsConfigured) throw new AuthError(503, '服务端尚未启用账号功能')
  const user = await getDb().user.findUnique({ where: { email: email.trim().toLowerCase() } })
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new AuthError(401, '邮箱或密码错误')
  }
  return createSession(user)
}

export async function getUserById(userId: string): Promise<AuthUser | null> {
  return getDb().user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, displayName: true },
  })
}

export function verifyToken(token: string): JwtPayload | null {
  if (!accountsConfigured) return null
  try {
    const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] })
    if (typeof decoded !== 'object' || !decoded ||
        typeof decoded.userId !== 'string' || !decoded.userId ||
        typeof decoded.email !== 'string' || typeof decoded.exp !== 'number') return null
    return { userId: decoded.userId, email: decoded.email }
  } catch {
    return null
  }
}

export function extractUserId(authHeader: string | undefined): string | null {
  if (!authHeader?.startsWith('Bearer ')) return null
  return verifyToken(authHeader.slice(7))?.userId ?? null
}

// Express 4 不会自动转交 Promise rejection。统一校验身份并将异步错误交给应用处理。
export function authenticated(
  handle: (req: Request, res: Response, userId: string) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    const userId = extractUserId(req.headers.authorization)
    if (!userId) {
      res.status(401).json({ success: false, error: '请先登录' })
      return
    }
    handle(req, res, userId).catch(next)
  }
}
