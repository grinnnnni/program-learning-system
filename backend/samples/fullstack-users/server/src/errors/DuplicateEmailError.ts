// 업무 규칙 위반(이메일 중복)을 표현하는 오류
export class DuplicateEmailError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DuplicateEmailError'
  }
}
