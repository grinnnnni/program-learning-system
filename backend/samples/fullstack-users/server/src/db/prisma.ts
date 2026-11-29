import { PrismaClient } from '@prisma/client'

// 애플리케이션 전체에서 하나의 DB 클라이언트를 공유한다 (모듈 import로 연결)
export const prisma = new PrismaClient()
