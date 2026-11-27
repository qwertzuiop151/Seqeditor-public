// Issue #202 (review of the alignment panel, 13.11.2026). The panel cannot be mounted in the node test environment (canvas, layout),
// so these are guards on its SOURCE for the rules that were broken; what they stand for is measured in the running window by
// dev/harness/ui-review-alignment-issue202-zoom-walk.mjs (exit code).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const panel = readFileSync(fileURLToPath(new URL('./AlignmentPanel.tsx', import.meta.url)), 'utf8')
const code = panel.split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('{/*')).join('\n')

describe('alignment panel below 100 %', () => {
  // The requirement turned round: the rows used to be REPLACED by a sentence below 100 %.
  it('does not replace the rows by a sentence: the rows are drawn at every zoom', () => {
    expect(code).not.toMatch(/Bases are shown at/)
    expect(code).not.toMatch(/seqVisible/)
    expect(code).toMatch(/letters=\{lettersFit\}/)
  })

  it('draws a row without letters as bars whose height differs between agreement and difference', () => {
    expect(code).toMatch(/if \(!letters\)/)
    expect(code).toMatch(/BAND_H/)
  })
})

describe('alignment panel above 100 %', () => {
  // Look "C", chosen 13.11.2026: the letters grow with the zoom up to twice their size, a mark fills its column.
  it('scales the letters with the column width up to MAX_LETTER_SCALE and draws a mark as wide as its column', () => {
    expect(code).toMatch(/const MAX_LETTER_SCALE = 2/)
    expect(code).toMatch(/const scale = Math\.max\(1, Math\.min\(MAX_LETTER_SCALE, chPx \/ base\.adv\)\)/)
    expect(code).toMatch(/if \(chPx > adv \+ 2\) ctx\.rect\(cx - chPx \/ 2, boxTop - 2, chPx, asc \+ desc \+ 4\)/)
  })

  // The looks not chosen (letters fixed at 13 px, marks as separate chips) were behind a provisional switch.
  it('has no switch between looks left', () => {
    expect(code).not.toMatch(/__seqEditorAlignZoomLook/)
  })
})

describe('alignment panel zoom', () => {
  it('takes its arithmetic from zoomSteps.ts (tested there) and no longer multiplies by a wheel delta itself', () => {
    expect(code).toMatch(/scrollLeftAfterZoom\(container\.scrollLeft, ax, SEQ_PAD_L,/)
    expect(code).toMatch(/nextZoomStep\(zoomRef\.current, dir\)/)
    expect(code).toMatch(/wheelZoom\(zoomRef\.current, e\.deltaY\)/)
    expect(code).not.toMatch(/delta \* 0\.002/)
  })

  it('uses ONE value for the left padding of the rows and for the zoom anchor', () => {
    expect(code).toMatch(/padding: `0 12px 32px \$\{SEQ_PAD_L\}px`/)
  })
})

describe('alignment panel name column', () => {
  it('follows the rows by a transform, never by its own scrollTop (which is clamped earlier than the rows)', () => {
    expect(code).toMatch(/nameInnerRef\.current\.style\.transform = `translateY\(/)
    expect(code).not.toMatch(/nameScrollRef\.current\.scrollTop\s*=/)
  })

  it('has a border that is dragged, and the width is remembered', () => {
    expect(code).toMatch(/role="separator"/)
    expect(code).toMatch(/localStorage\.setItem\(NAME_W_KEY/)
  })
})

describe('alignment panel feature names', () => {
  it('are moved along their bar to stay in view (a name fixed at the first column of its bar left most bars nameless)', () => {
    expect(code).toMatch(/<text className="aln-feat-name" x=\{textX\} data-x=\{textX\} data-room=\{room\}/)
    // ... once the view has come to rest, not on every scroll frame (measured: +16 to +27 % per step of an Overview drag)
    expect(code).toMatch(/recomputeView\(\); scheduleFeatureLabels\(\)/)
    expect(code).toMatch(/setTimeout\(\(\) => \{ labelTimer\.current = null; positionFeatureLabels\(\) \}, LABEL_REST_MS\)/)
    expect(code).toMatch(/el\.setAttribute\('x', want\)/)
  })

  // Measured 13.11.2026 (ms of main-thread time per step of an Overview drag; the build before: 4.9): names as
  // elements with CSS sticky positioning 7.0, names as elements moved by a transform 5.7. Neither comes back.
  it('are SVG text, not a layer of elements, and nothing in the panel uses CSS sticky positioning', () => {
    expect(code).not.toMatch(/position: sticky/)
    expect(code).not.toMatch(/aln-feat-label/)
  })
})
