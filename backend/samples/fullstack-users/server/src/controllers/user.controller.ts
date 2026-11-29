import type { NextFunction, Request, Response } from 'express'
import { DuplicateEmailError } from '../errors/DuplicateEmailError'
import { userService } from '../services/user.service'

export const userController = {
  // GET /api/users
  async list(req: Request, res: Response) {
    const users = await userService.findAll()
    res.json(users)
  },

  // POST /api/users
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await userService.register(req.body)
      res.status(201).json(user)
    } catch (e) {
      if (e instanceof DuplicateEmailError) {
        return res.status(409).json({ message: e.message })
      }
      next(e)
    }
  },
}
