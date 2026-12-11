// 패널 제목의 순번 아이콘 (① 대신 둥근 숫자 배지)
// plain: 회색 톤 (회색 이름표 · 버튼 안에서 원래 색을 유지할 때)
export default function NumIcon({ n, plain }: { n: number; plain?: boolean }) {
  return <span className={`num-ico ${plain ? 'plain' : ''}`} aria-label={`${n}번`}>{n}</span>
}
