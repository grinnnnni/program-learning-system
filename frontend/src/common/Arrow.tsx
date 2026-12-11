// 짧고 끝이 둥근(뭉뚝한) 화살표: 글자 → ← 대신 쓴다 (업무 계층 바 · 관계 · 파일 간 이동)
const TURN = { right: undefined, left: 'scaleX(-1)', down: 'rotate(90deg)', up: 'rotate(-90deg)' } as const

export default function Arrow({ dir = 'right', className = '' }: { dir?: keyof typeof TURN; className?: string }) {
  return (
    <svg className={`arrow-ico ${className}`} width="12" height="10" viewBox="0 0 12 10" fill="none" stroke="currentColor" strokeWidth="2.2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={TURN[dir] ? { transform: TURN[dir] } : undefined}>
      <path d="M1.5 5h7.5" /><path d="M6.5 2 9.5 5 6.5 8" />
    </svg>
  )
}

/** ↳ 대신: 아래로 내려가 오른쪽으로 꺾이는 뭉뚝한 화살표 (안쪽으로 들어가기) */
export function ArrowInto({ className = '' }: { className?: string }) {
  return (
    <svg className={`arrow-ico ${className}`} width="12" height="11" viewBox="0 0 12 11" fill="none" stroke="currentColor" strokeWidth="2.2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 1.5v3.5a1.5 1.5 0 0 0 1.5 1.5h6" /><path d="M7 3.8 9.7 6.5 7 9.2" />
    </svg>
  )
}
