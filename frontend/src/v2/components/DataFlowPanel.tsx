// 데이터 따라가기 패널: 변수 하나가 어디서 와서 어디로 가는지, 이름이 바뀌는 곳마다 한 단계씩 보여준다.
// 단계를 누르면 그 파일 · 줄로 이동한다. (따라가는 규칙은 dataFlow.ts)
import { useState } from 'react'
import { create } from 'zustand'
import { HOP_LABEL, type DataTrace, type Hop } from '../dataFlow.ts'
import { useV2 } from '../store.ts'
import { fileName } from '../views/shared.ts'

// ---------------------------------------------------------------------------
// 패널 열기 / 닫기 (어느 화면에서 열어도 같은 패널)
// ---------------------------------------------------------------------------

interface TraceState {
  trace: DataTrace | null
  show: (t: DataTrace | null) => void
  close: () => void
}

export const useDataTrace = create<TraceState>((set) => ({
  trace: null,
  show: (trace) => set({ trace }),
  close: () => set({ trace: null }),
}))

// ---------------------------------------------------------------------------
// 패널
// ---------------------------------------------------------------------------

export default function DataFlowPanel() {
  const trace = useDataTrace((s) => s.trace)
  const close = useDataTrace((s) => s.close)
  const [showGuide, setShowGuide] = useState(false)
  if (!trace) return null

  // 단계를 누르면 그 파일 · 줄로 이동 (◀ 로 돌아올 수 있게 이동 이력에 남긴다)
  const go = (hop: Hop) => useV2.getState().jumpTo(hop.file, hop.line)

  const nothingFound = !trace.from.length && !trace.to.length
  return (
    <aside className="df-panel" aria-label="데이터 따라가기">
      <header className="df-head">
        <div>
          <div className="df-title">🔗 데이터 따라가기 <code>{trace.name}</code></div>
          <div className="df-sub">같은 데이터가 파일을 넘어가며 이름이 바뀌는 곳을 순서대로 보여줍니다. 단계를 누르면 그 코드로 이동합니다.</div>
        </div>
        <button className="icon-btn" onClick={close} aria-label="닫기" title="닫기">✕</button>
      </header>

      <div className="df-body">
        <Section title="⬆ 어디서 왔나" empty="이 자리에서 처음 만들어졌거나, 들어온 곳을 찾지 못했습니다." hops={trace.from} onGo={go} />

        <div className="df-here" onClick={() => go(trace.here)} title="지금 보고 있는 곳으로 이동">
          <div className="df-here-label">📍 지금 보는 곳 · {fileName(trace.here.file)}:{trace.here.line}</div>
          <code>{trace.here.code}</code>
        </div>

        <Section title="⬇ 어디로 가나" empty="다른 함수 · 파일로 넘겨지지 않고 여기서만 쓰입니다." hops={trace.to} onGo={go} />

        {nothingFound && (
          <p className="df-note">이 이름은 이 자리에서만 쓰이는 것 같습니다. 함수 매개변수 · state · 함수에 넘기는 값을 눌러 보면 더 멀리 따라갈 수 있습니다.</p>
        )}

        <button className="df-guide-toggle" onClick={() => setShowGuide((v) => !v)}>
          {showGuide ? '▾' : '▸'} 데이터가 옮겨 가는 길 (읽는 법)
        </button>
        {showGuide && <Guide />}
        <p className="df-note">코드를 실행하지 않고 글자만 보고 찾았기 때문에, 놓치거나 틀린 연결이 있을 수 있습니다.</p>
      </div>
    </aside>
  )
}

/** 단계 목록. 앞 단계와 이름이 달라지면 「이름 바뀜」 표시 */
function Section({ title, empty, hops, onGo }: { title: string; empty: string; hops: Hop[]; onGo: (h: Hop) => void }) {
  return (
    <section className="df-section">
      <h4>{title}</h4>
      {hops.length === 0 && <p className="df-note">{empty}</p>}
      <ol className="df-list">
        {hops.map((hop, i) => {
          const prev = hops[i - 1]
          const renamed = !!prev && baseOf(prev.name) !== baseOf(hop.name) && isName(hop.name) && isName(prev.name)
          const label = HOP_LABEL[hop.kind]
          return (
            <li key={i} className={`df-hop k-${hop.kind}`} style={{ marginLeft: hop.depth * 14 }}>
              <button className="df-hop-btn" onClick={() => onGo(hop)} title={`${hop.file}:${hop.line} 로 이동`}>
                <div className="df-hop-top">
                  <span className="df-kind">{label.icon} {label.label}</span>
                  {renamed && <span className="df-renamed">이름 바뀜 {baseOf(prev.name)} → {baseOf(hop.name)}</span>}
                  <span className="df-loc">{fileName(hop.file)}:{hop.line}</span>
                </div>
                <div className="df-text">{hop.text}</div>
                <code className="df-code">{hop.code}</code>
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** req.body → req, form → form */
const baseOf = (name: string) => name.split('.')[0]
/** 식(예: { ...input })이 아닌 이름인지 */
const isName = (name: string) => /^[\w$]+(\.[\w$]+)*$/.test(name)

function Guide() {
  return (
    <dl className="df-guide">
      <dt>📦 import</dt><dd>다른 <b>파일</b>에서 만든 것을 가져와 씁니다.</dd>
      <dt>📥 매개변수 · 📤 넘겨줌</dt><dd>함수를 부르는 쪽이 <code>f(값)</code>으로 넘기면, 함수는 자기 매개변수 이름으로 받습니다. 여기서 이름이 가장 자주 바뀝니다.</dd>
      <dt>↩️ 반환값</dt><dd>함수가 <code>return 값</code>으로 돌려주면, 부른 쪽이 <code>const x = f()</code>처럼 새 이름에 담습니다.</dd>
      <dt>🗃 state</dt><dd>React 화면이 기억하는 상자입니다. <code>setX(값)</code>으로 넣고, <code>x</code>로 꺼내 씁니다.</dd>
      <dt>✂️ 구조 분해</dt><dd><code>{'const { email } = obj'}</code>처럼 객체 안의 값을 꺼내 새 이름으로 씁니다.</dd>
      <dt>🌐 HTTP 요청 · 응답</dt><dd>화면이 서버로 보낸 값은 서버에서 <code>req.body</code>가 되고, 서버가 <code>res.json(값)</code>으로 보낸 값은 화면에서 응답의 <code>data</code>가 됩니다.</dd>
    </dl>
  )
}
