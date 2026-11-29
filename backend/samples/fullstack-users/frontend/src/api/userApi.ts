import axios from 'axios'
import type { SignupForm, User } from '../types/user'

// 서버 API 클라이언트: 모든 요청 앞에 /api가 붙는다
const api = axios.create({ baseURL: '/api' })

export const fetchUsers = async (): Promise<User[]> => {
  const res = await api.get('/users')
  return res.data
}

export async function createUser(form: SignupForm): Promise<User> {
  const res = await api.post('/users', form)
  return res.data
}
