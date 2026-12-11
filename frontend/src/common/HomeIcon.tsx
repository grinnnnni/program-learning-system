// 메인화면(처음 프로젝트를 열었을 때 화면) 아이콘: 둥근 선의 집 모양
export default function HomeIcon({ className = '' }: { className?: string }) {
  return (
    <svg className={`home-ico ${className}`} width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 7.2 8 2.5l5.5 4.7" /><path d="M4 6v7.5h8V6" /><path d="M6.6 13.5V10h2.8v3.5" />
    </svg>
  )
}
