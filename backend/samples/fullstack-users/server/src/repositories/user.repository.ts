import { prisma } from '../db/prisma'

export const userRepository = {
  findAll: () => prisma.user.findMany({ select: { id: true, email: true, name: true } }),

  findByEmail: (email: string) => prisma.user.findUnique({ where: { email } }),

  create: (data: { email: string; name: string; password: string }) => prisma.user.create({ data }),
}
