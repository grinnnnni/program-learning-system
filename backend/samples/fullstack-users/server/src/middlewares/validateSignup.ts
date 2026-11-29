import type { NextFunction, Request, Response } from 'express'

// 요청 본문 검증 미들웨어: 통과하면 next()로 다음 핸들러에 넘긴다
export function validateSignup(req: Request, res: Response, next: NextFunction) {
  const { email, password } = req.body
  if (!email || !email.includes('@')) {
    return res.status(400).json({ message: '이메일 형식이 올바르지 않습니다.' })
  }
  if (!password || password.length < 8) {
    return res.status(400).json({ message: '비밀번호는 8자 이상이어야 합니다.' })
  }
  next()
}
