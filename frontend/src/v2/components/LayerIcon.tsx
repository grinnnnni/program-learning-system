// 업무 계층 아이콘: 이모지 대신 단색 선 아이콘 → 계층 색(currentColor)으로 일관되게 칠해진다
import type { Layer } from '../types.ts'

const PATHS: Record<Layer, React.ReactNode> = {
  // 화면: 모니터
  VIEW: <><rect x="2" y="3" width="12" height="8.5" rx="1.5" /><path d="M6 14h4M8 11.5V14" /></>,
  // API 요청: 안테나 전파
  CLIENT: <><circle cx="8" cy="9" r="1.4" /><path d="M5.2 6.2a4 4 0 0 0 0 5.6M10.8 6.2a4 4 0 0 1 0 5.6M3.2 4.2a7 7 0 0 0 0 9.6M12.8 4.2a7 7 0 0 1 0 9.6" /></>,
  // 요청 분기: 갈라지는 화살표
  CONTROLLER: <><path d="M2.5 8h3.5l4-4h3.5M10 8h3.5" /><path d="M11.5 2.2 13.5 4l-2 1.8M11.5 6.2 13.5 8l-2 1.8" /><path d="M6 8l4 4h3.5M11.5 10.2 13.5 12l-2 1.8" /></>,
  // 업무 규칙: 톱니
  SERVICE: <><circle cx="8" cy="8" r="2.2" /><path d="M8 1.8v1.8M8 12.4v1.8M1.8 8h1.8M12.4 8h1.8M3.6 3.6l1.3 1.3M11.1 11.1l1.3 1.3M3.6 12.4l1.3-1.3M11.1 4.9l1.3-1.3" /></>,
  // 데이터 접근: 폴더
  MAPPER: <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.8l1.5 1.6h4.7A1.5 1.5 0 0 1 14 6.1v5.4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z" />,
  // DB: 원통
  DATABASE: <><ellipse cx="8" cy="3.8" rx="5" ry="1.8" /><path d="M3 3.8v8.4c0 1 2.2 1.8 5 1.8s5-.8 5-1.8V3.8M3 8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8" /></>,
  // 데이터 객체: 상자
  DOMAIN: <><path d="M8 1.8 14 5v6l-6 3.2L2 11V5z" /><path d="M2 5l6 3.2L14 5M8 8.2v6" /></>,
  // 설정: 렌치
  CONFIG: <path d="M10.5 2.2a3.3 3.3 0 0 0-3.2 4.3L2.5 11.3a1.4 1.4 0 0 0 2 2l4.8-4.8a3.3 3.3 0 0 0 4.3-4.3l-2 2-1.7-.3-.3-1.7z" />,
  // 기타: 문서
  OTHER: <><path d="M4 1.8h5l3.2 3.2v8.7a.6.6 0 0 1-.6.6H4a.6.6 0 0 1-.6-.6V2.4a.6.6 0 0 1 .6-.6z" /><path d="M9 1.8V5h3.2" /></>,
}

export default function LayerIcon({ layer, size = 14 }: { layer: Layer; size?: number }) {
  return (
    <svg className="layer-ico" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[layer]}
    </svg>
  )
}
