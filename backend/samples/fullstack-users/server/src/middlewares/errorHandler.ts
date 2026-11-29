import type { NextFunction, Request, Response } from 'express'

// 처리되지 않은 오류를 500 응답으로 바꾸는 에러 처리 미들웨어
export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction) {
  console.error(err)
  res.status(500).json({ message: '서버 오류가 발생했습니다.' })
}
