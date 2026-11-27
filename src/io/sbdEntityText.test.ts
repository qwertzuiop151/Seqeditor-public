// Issue #181: a .sbd name showed "seq ok&#x1E;&#x1F;" — two control characters escaped as XML text by
// a program upstream of SeqBuilder, and kept by SeqBuilder as part of the name. The corpus carries the
// same mechanism as `&quot;` in 20 files. The reader turns such escapes back into characters and drops
// what decodes to a control character.
import { describe, it, expect } from 'vitest'
import { decodeEntityText } from './sbdBinary'

describe('decodeEntityText', () => {
  it('drops escaped control characters (the reported name)', () => {
    expect(decodeEntityText('seq ok&#x1E;&#x1F;')).toBe('seq ok')
    expect(decodeEntityText('seq ok&#30;&#31;')).toBe('seq ok')
  })

  it('turns the named escapes back into their characters (the corpus notes)', () => {
    expect(decodeEntityText('&quot;B&quot; overhang from GreenGate')).toBe('"B" overhang from GreenGate')
    expect(decodeEntityText('R&amp;D &lt;5&gt; it&apos;s')).toBe("R&D <5> it's")
    expect(decodeEntityText('lacZ&#x3B1;')).toBe('lacZα')
  })

  it('leaves text without an escape exactly as it is, a lone "&" included', () => {
    for (const s of ['AmpR', 'GFP & mCherry', '  padded  ', 'A&B;', '&nbsp; is not decoded']) expect(decodeEntityText(s)).toBe(s)
  })

  it('keeps a malformed reference as text rather than inventing a character', () => {
    expect(decodeEntityText('x&#x110000;y')).toBe('x&#x110000;y')
    expect(decodeEntityText('x&#0;y')).toBe('x&#0;y')
  })
})
