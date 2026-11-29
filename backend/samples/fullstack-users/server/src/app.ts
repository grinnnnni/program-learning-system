import express from 'express'
import { errorHandler } from './middlewares/errorHandler'
import userRouter from './routes/user.routes'

const app = express()

app.use(express.json())
app.use('/api/users', userRouter)
app.use(errorHandler)

app.listen(4000, () => console.log('server on :4000'))

export default app
