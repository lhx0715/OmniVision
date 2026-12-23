import { Router } from 'express'
import { z } from 'zod'
import { authenticated, registerUser, loginUser, getUserById } from '../services/authService.js'

const router = Router()

const credentials = z.object({
  email: z.string({ required_error: '请输入邮箱' }).trim().email('邮箱格式不正确').max(255, '邮箱过长'),
  password: z.string({ required_error: '请输入密码' }).min(1, '请输入密码'),
  displayName: z.string().trim().max(80, '昵称最多 80 个字符').optional(),
})

for (const action of ['register', 'login'] as const) {
  router.post('/' + action, (req, res, next) => {
    const result = credentials.safeParse(req.body)
    if (!result.success) {
      const issue = result.error.issues[0]
      const error = issue.code === 'invalid_type' ? '请填写有效的账号信息' : issue.message
      res.status(400).json({ success: false, error })
      return
    }
    const { email, password, displayName } = result.data
    const operation = action === 'register'
      ? registerUser(email, password, displayName)
      : loginUser(email, password)

    operation.then(({ user, token }) => {
      res.json({ success: true, user, token })
    }).catch(next)
  })
}

router.get('/me', authenticated(async (_req, res, userId) => {
  const user = await getUserById(userId)
  if (!user) {
    res.status(401).json({ success: false, error: '用户不存在' })
    return
  }
  res.json({ success: true, user })
}))

export default router
