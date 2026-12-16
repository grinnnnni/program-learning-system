const BASE = (import.meta.env.VITE_API as string | undefined) ?? '/api'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, init)
  return res.json()
}

export const createUser = (body: { email: string; name: string }) =>
  req<{ id: number }>('/users', { method: 'POST', body: JSON.stringify(body) })
export const getUser = (id: number) => req<{ id: number }>(`/users/${id}`)
