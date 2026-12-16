import { useState } from 'react'
import { createUser } from './api'

export default function UserForm() {
  const [form, setForm] = useState({ email: '', name: '' })
  const save = () => createUser(form)
  return <button onClick={save}>{form.name}</button>
}
