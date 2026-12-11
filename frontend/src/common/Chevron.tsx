// 펼치기 · 접기 꺾쇠 아이콘 (▸ ▾ 대신). open이면 아래로 회전한다
export default function Chevron({ open }: { open: boolean }) {
  return (
    <svg className={`chev-ico ${open ? 'open' : ''}`} width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4.5 2.5 8 6l-3.5 3.5" />
    </svg>
  )
}
