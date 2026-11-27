// PHASE 0/3 SPIKE (BL-01 multi-window). Two OVE <Editor> instances in the ONE shared
// store, each hosted in a draggable/resizable/minimizable DocWindow whose TITLE BAR
// shows the document's file name (author spec 2026-07-13). Proves the MDI window chrome
// + multi-instance together. Reached at /?spike=two in dev. A shared top menu bar acting
// on the focused window comes when this is integrated into the real app (Phase 2).
import { useEffect, useState } from 'react'
import { Editor, updateEditor } from '@teselagen/ove'
import store from '../ove/store'
import { showSequenceMapFirst } from '../editor/panels'
import DocWindow, { type WindowGeometry } from '../workspace/DocWindow'
import { useEnzymeUniverse } from '../enzymes/useEnzymeUniverse'

function seed(name: string, sequence: string, seqName: string) {
  updateEditor(store, name, { readOnly: false, sequenceData: { name: seqName, sequence, circular: false } })
  showSequenceMapFirst(name)
}

interface Doc {
  id: string
  title: string
  geometry: WindowGeometry
  z: number
  minimized: boolean
}

export default function TwoEditors() {
  // The one enzyme universe, like every other <Editor> in the app (issue #119) — a spike reachable
  // at /?spike=two is still a mounted editor, and an exception here would be a hole in the guard.
  const universe = useEnzymeUniverse()
  const [docs, setDocs] = useState<Doc[]>([
    { id: 'docA', title: 'pBlue.gb', geometry: { x: 30, y: 40, w: 480, h: 460 }, z: 1, minimized: false },
    { id: 'docB', title: 'pRed.gb', geometry: { x: 380, y: 90, w: 480, h: 460 }, z: 2, minimized: false },
  ])
  const [topZ, setTopZ] = useState(2)
  const [focusedId, setFocusedId] = useState('docB')

  useEffect(() => {
    seed('docA', 'ATGCATGCATGCGGATCCAAGCTTGAATTCACGCGTATGCATGC', 'pBlue.gb')
    seed('docB', 'TTTTGGGGCCCCAAAATTTTGGGGCCCCAAAAGAATTCTTTTGGGG', 'pRed.gb')
  }, [])

  const patch = (id: string, p: Partial<Doc>) => setDocs((ds) => ds.map((d) => (d.id === id ? { ...d, ...p } : d)))
  const focus = (id: string) => {
    const z = topZ + 1
    setTopZ(z)
    setFocusedId(id)
    patch(id, { z })
  }

  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh', background: '#0e1116', overflow: 'hidden' }}>
      <div style={{ padding: '6px 12px', font: '12px monospace', color: '#9fb4d0' }}>
        SPIKE: MDI windows (drag by the title bar; resize bottom-right; _ minimizes). Focused: {focusedId}
      </div>
      {docs.map((d) => (
        <DocWindow
          key={d.id}
          title={d.title}
          geometry={d.geometry}
          z={d.z}
          focused={focusedId === d.id}
          minimized={d.minimized}
          maximized={false}
          onGeometry={(g) => patch(d.id, { geometry: g })}
          onFocus={() => focus(d.id)}
          onToggleMinimize={() => patch(d.id, { minimized: !d.minimized })}
          onToggleMaximize={() => {}}
        >
          <Editor editorName={d.id} showMenuBar={false} additionalEnzymes={universe} />
        </DocWindow>
      ))}
    </div>
  )
}
