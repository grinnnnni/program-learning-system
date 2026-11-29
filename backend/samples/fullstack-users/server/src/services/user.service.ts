import bcrypt from 'bcrypt'
import { DuplicateEmailError } from '../errors/DuplicateEmailError'
import { userRepository } from '../repositories/user.repository'

export const userService = {
  findAll() {
    return userRepository.findAll()
  },

  async register(input: { email: string; name: string; password: string }) {
    // 업무 규칙 1: 이메일은 중복될 수 없다
    const exists = await userRepository.findByEmail(input.email)
    if (exists) {
      throw new DuplicateEmailError('이미 가입된 이메일입니다.')
    }
    // 업무 규칙 2: 비밀번호는 해시로 저장한다
    const hashed = await bcrypt.hash(input.password, 10)
    return userRepository.create({ ...input, password: hashed })
  },
}
