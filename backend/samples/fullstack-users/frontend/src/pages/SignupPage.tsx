import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { createUser } from '../api/userApi'
import type { SignupForm } from '../types/user'

// 회원가입 화면
export default function SignupPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState<SignupForm>({ email: '', name: '', password: '' })
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    // 업무 규칙: 이메일과 비밀번호는 필수
    if (!form.email || !form.password) {
      setError('이메일과 비밀번호를 입력하세요.')
      return
    }
    try {
      await createUser(form)
      navigate('/')
    } catch (err) {
      setError('이미 가입된 이메일입니다.')
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <h2>회원가입</h2>
      <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="이메일" />
      <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="이름" />
      <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="비밀번호" />
      {error && <p className="error">{error}</p>}
      <button type="submit">가입하기</button>
    </form>
  )
}
