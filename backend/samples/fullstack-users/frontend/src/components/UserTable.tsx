import type { User } from '../types/user'

interface Props {
  users: User[]
}

// 회원 목록 표 (props로 받은 데이터만 그린다)
export default function UserTable({ users }: Props) {
  return (
    <table>
      <thead>
        <tr><th>이메일</th><th>이름</th></tr>
      </thead>
      <tbody>
        {users.map((u) => (
          <tr key={u.id}><td>{u.email}</td><td>{u.name}</td></tr>
        ))}
      </tbody>
    </table>
  )
}
