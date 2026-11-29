import { Router } from 'express'
import { userController } from '../controllers/user.controller'
import { validateSignup } from '../middlewares/validateSignup'

const router = Router()

router.get('/', userController.list)
router.post('/', validateSignup, userController.create)

export default router
