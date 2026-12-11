// Monaco Editor를 CDN이 아닌 로컬 번들로 사용하도록 설정한다.
import * as monaco from 'monaco-editor'
import { loader } from '@monaco-editor/react'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker'
import CssWorker from 'monaco-editor/language/css/css.worker?worker'

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'typescript' || label === 'javascript') return new TsWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker()
    return new EditorWorker()
  },
}

// Ctrl + 마우스 올리기 밑줄은 이 앱이 실제로 이동시킬 수 있는 곳에만 직접 긋는다 (CodeEditor의 linkAt).
// Monaco 자체의 「정의로 이동」 · 문서 링크 밑줄은 눌러도 이동하지 않으므로 끈다.
for (const d of [monaco.typescript.typescriptDefaults, monaco.typescript.javascriptDefaults]) {
  d.setModeConfiguration({ ...d.modeConfiguration, definitions: false, references: false, documentHighlights: false })
}
for (const d of [monaco.html.htmlDefaults, monaco.html.handlebarDefaults, monaco.html.razorDefaults]) {
  d.setModeConfiguration({ ...d.modeConfiguration, links: false })
}

loader.config({ monaco })
