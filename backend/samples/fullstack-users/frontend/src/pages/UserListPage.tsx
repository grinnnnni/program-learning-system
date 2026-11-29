import { useEffect, useState } from 'react'
import { fetchUsers } from '../api/userApi'
import UserTable from '../components/UserTable'
import type { User } from '../types/user'

// 회원 목록 화면
export default function UserListPage() {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchUsers()
      .then(setUsers)
      .finally(() => setLoading(false))
  }, [])

  if (loading) return <p>불러오는 중…</p>
  return (
    <section>
      <h2>회원 목록</h2>
      <UserTable users={users} />
    </section>
  )
}
