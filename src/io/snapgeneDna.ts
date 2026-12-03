// Reads a SnapGene .dna file: the sequence, the topology flag, the name and description, every feature with ALL its qualifiers, and the primer binding sites.
//
// Until 2.17.13 a .dna file went through the SnapGene reader of bio-parsers, which takes only the name, type, ranges, direction and colour of a feature: every qualifier was dropped
// (note, product, translation, gene, db_xref ...; 359 values on 119 features in a corpus of 23 public files, none kept), a segment of type "gap" counted as a location of its feature (the gap of a
// spliced CDS was translated with it), and the primers packet was not read at all (34 primers, none kept). This reader walks the packets itself, in the order and with the meaning that SnapGene
// writes and that the SnapGene reader of Biopython documents (Bio/SeqIO/SnapGeneIO.py is the reference for the rules below and the oracle of the tests).
//
// A SnapGene file is a row of packets: one byte for the type, four bytes (big-endian) for the length, the data. Read here:
//   0x09 cookie        "SnapGene" and the versions: the check that this is a SnapGene file
//   0x00 DNA           a flags byte (bit 0 = circular), then the bases
//   0x0A Features      XML: Feature (name, type, directionality) > Segment (range "a-b", 1-based inclusive, type standard or gap) and Q (qualifier) > V (value: text, int or predef)
//   0x05 Primers       XML: Primer (name, sequence) > BindingSite (location, boundStrand, annealedBases, meltingTemperature, simplified), HybridizationParams (the minimum a site must reach to be shown)
//   0x06 Notes         XML: CustomMapLabel (the name of the map), Description
// Every other packet (enzyme sets, display settings, the sequence history) is of no use here and is skipped.
//
// No DOM: the library index reads files in a worker, which has no DOMParser. The XML of these packets is small and regular, `parseXml` below reads exactly that (elements, attributes, text, entities).

/** An element of the XML of a packet. */
export interface XmlElement {
  tag: string
  attrs: Record<string, string>
  children: XmlElement[]
  /** The text directly inside the element, entities decoded. */
  text: string
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const decodeEntities = (s: string): string =>
  s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[body] ?? whole
  })

/** The elements of an XML text as a tree. Reads declarations, comments, CDATA, self-closing tags, attributes in single or double quotes and the five named entities with numeric ones. */
export function parseXml(xml: string): XmlElement {
  const root: XmlElement = { tag: '#root', attrs: {}, children: [], text: '' }
  const stack: XmlElement[] = [root]
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
  const attribute = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  while ((m = token.exec(xml)) !== null) {
    const top = stack[stack.length - 1]
    if (m[1] !== undefined) top.text += m[1]
    else if (m[2] !== undefined) {
      if (stack.length > 1) stack.pop()
    } else if (m[3] !== undefined) {
      const el: XmlElement = { tag: m[3], attrs: {}, children: [], text: '' }
      for (const a of m[4].matchAll(attribute)) el.attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '')
      top.children.push(el)
      if (m[5] !== '/') stack.push(el)
    } else if (m[6] !== undefined) top.text += decodeEntities(m[6])
  }
  return root
}

const descendants = (el: XmlElement, tag: string): XmlElement[] => el.children.flatMap((c) => (c.tag === tag ? [c, ...descendants(c, tag)] : descendants(c, tag)))
const childrenOf = (el: XmlElement, tag: string): XmlElement[] => el.children.filter((c) => c.tag === tag)
/** SnapGene writes rich text into names and values: `<html><body>text</body></html>`. The tags go, the text stays. */
const withoutTags = (s: string): string => s.replace(/<[^>]+>/g, '')

/** A feature as the open path of the app holds it (the shape bio-parsers gave it, with its notes). */
export interface SnapgeneFeature {
  name: string
  type: string
  strand: 1 | -1
  arrowheadType: 'NONE' | 'TOP' | 'BOTTOM' | 'BOTH'
  /** 0-based, inclusive; `start > end` where the feature lies across the origin. */
  start: number
  end: number
  /** The standard segments, where there are two or more (a gap segment is no location). */
  locations?: { start: number; end: number }[]
  color?: string
  /** Every qualifier of the file: name to its values, in the order of the file. */
  notes: Record<string, string[]>
}

export interface SnapgenePrimerSite {
  name: string
  type: 'primer_bind'
  strand: 1 | -1
  forward: boolean
  start: number
  end: number
  notes: Record<string, string[]>
}

export interface SnapgeneDna {
  sequence: string
  circular: boolean
  /** The name the map was given in SnapGene (Notes: CustomMapLabel), where it has one. */
  name?: string
  description?: string
  features: SnapgeneFeature[]
  primers: SnapgenePrimerSite[]
}

const DIRECTIONS: Record<string, [1 | -1, SnapgeneFeature['arrowheadType']]> = {
  '0': [1, 'NONE'], // not directional
  '1': [1, 'TOP'], // forward
  '2': [-1, 'BOTTOM'], // reverse
  '3': [1, 'BOTH'], // both directions
}

const rangeOf = (spec: string): [number, number] | null => {
  const m = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(spec)
  return m ? [Number(m[1]), Number(m[2])] : null
}

function featuresOf(xml: XmlElement): SnapgeneFeature[] {
  const out: SnapgeneFeature[] = []
  for (const f of descendants(xml, 'Feature')) {
    const [strand, arrowheadType] = DIRECTIONS[f.attrs.directionality ?? ''] ?? [1, 'NONE']
    let color: string | undefined
    const spans: { start: number; end: number }[] = []
    for (const s of childrenOf(f, 'Segment')) {
      if ((s.attrs.type ?? 'standard') === 'gap') continue
      const r = rangeOf(s.attrs.range ?? '')
      if (!r) throw new Error('A feature of the file has a segment without a range.')
      spans.push({ start: r[0] - 1, end: r[1] - 1 })
      if (s.attrs.color && s.attrs.color !== 'noColor') color = s.attrs.color
    }
    if (spans.length === 0) throw new Error('A feature of the file has no location.')
    const notes: Record<string, string[]> = {}
    for (const q of childrenOf(f, 'Q')) {
      const key = q.attrs.name
      if (!key) throw new Error('A qualifier of the file has no name.')
      const values: string[] = []
      for (const v of childrenOf(q, 'V')) {
        const raw = v.attrs.text ?? v.attrs.predef ?? v.attrs.int
        if (raw !== undefined) values.push(withoutTags(raw).replace(/\r\n|\r|\n/g, ' ').trim())
      }
      // the colour of a feature may also stand as a qualifier of its own; it is the colour, not a note
      if (key === 'color' && values[0]) color = values[0]
      // a qualifier that stands in the file more than once keeps the values of every one of its elements
      else notes[key] = [...(notes[key] ?? []), ...values]
    }
    const name = withoutTags(f.attrs.name ?? '')
    // the name is the name of the feature; a /label that says another thing is a note of its own
    if (notes.label && notes.label.length === 1 && notes.label[0] === name) delete notes.label
    const multi = spans.length > 1
    out.push({
      name,
      type: f.attrs.type || 'misc_feature',
      strand,
      arrowheadType,
      start: multi ? Math.min(...spans.map((s) => s.start)) : spans[0].start,
      end: multi ? Math.max(...spans.map((s) => s.end)) : spans[0].end,
      ...(multi ? { locations: spans } : {}),
      ...(color ? { color } : {}),
      notes,
    })
  }
  return out
}

function primersOf(xml: XmlElement): SnapgenePrimerSite[] {
  let minMatch = 0
  let minTm = 0
  for (const p of descendants(xml, 'HybridizationParams')) {
    minMatch = parseInt(p.attrs.minContinuousMatchLen ?? '0', 10) || 0
    minTm = parseInt(p.attrs.minMeltingTemperature ?? '0', 10) || 0
  }
  const out: SnapgenePrimerSite[] = []
  for (const primer of descendants(xml, 'Primer')) {
    const name = withoutTags(primer.attrs.name ?? '')
    const seen = new Set<string>()
    for (const site of childrenOf(primer, 'BindingSite')) {
      const r = rangeOf(site.attrs.location ?? '')
      if (!r) throw new Error('A primer binding site of the file has no location.')
      const strand: 1 | -1 = site.attrs.boundStrand === '1' ? -1 : 1
      // the sites SnapGene does not show: a duplicate marked as simplified, one that anneals over fewer bases or melts lower than the file's own hybridization settings
      const key = `${r[0]}-${r[1]}:${strand}`
      if (site.attrs.simplified === '1' && seen.has(key)) continue
      if (site.attrs.annealedBases !== undefined && site.attrs.annealedBases.length < minMatch) continue
      if (site.attrs.meltingTemperature !== undefined && parseInt(site.attrs.meltingTemperature, 10) < minTm) continue
      seen.add(key)
      // the locations of a primers packet are 0-based and inclusive
      out.push({ name, type: 'primer_bind', strand, forward: strand === 1, start: r[0], end: r[1], notes: {} })
    }
  }
  return out
}

/** Reads the bytes of a .dna file. Throws a sentence for a file that is no SnapGene file or ends inside a packet. */
export function parseSnapgeneDna(bytes: Uint8Array): SnapgeneDna {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const utf8 = new TextDecoder('utf-8')
  const ascii = new TextDecoder('latin1')
  // the cookie first: a text file read as packets would "end inside a packet" at its first four letters, which says nothing of what the file is
  if (bytes.byteLength < 13 || bytes[0] !== 0x09 || ascii.decode(bytes.subarray(5, 13)) !== 'SnapGene') throw new Error('The file is not a SnapGene file.')
  let at = 0
  let cookie = false
  let sequence: string | null = null
  let circular = false
  let features: SnapgeneFeature[] = []
  let primers: SnapgenePrimerSite[] = []
  let name: string | undefined
  let description: string | undefined
  while (at < bytes.byteLength) {
    if (at + 5 > bytes.byteLength) throw new Error('The file ends inside a packet.')
    const type = bytes[at]
    const length = view.getUint32(at + 1, false)
    const start = at + 5
    if (start + length > bytes.byteLength) throw new Error('The file ends inside a packet.')
    const data = bytes.subarray(start, start + length)
    at = start + length
    if (!cookie) {
      if (type !== 0x09 || length < 8 || ascii.decode(data.subarray(0, 8)) !== 'SnapGene') throw new Error('The file is not a SnapGene file.')
      cookie = true
      continue
    }
    if (type === 0x00) {
      if (sequence !== null) throw new Error('The file contains more than one sequence.')
      circular = (data[0] & 1) === 1
      sequence = ascii.decode(data.subarray(1))
    } else if (type === 0x0a) features = featuresOf(parseXml(utf8.decode(data)))
    else if (type === 0x05) primers = primersOf(parseXml(utf8.decode(data)))
    else if (type === 0x06) {
      const notes = parseXml(utf8.decode(data))
      const text = (tag: string): string | undefined => {
        const el = descendants(notes, tag)[0]
        return el ? withoutTags(el.text).trim() || undefined : undefined
      }
      name = text('CustomMapLabel')
      description = text('Description')
    }
  }
  if (!cookie) throw new Error('The file is not a SnapGene file.')
  if (sequence === null) throw new Error('The file contains no sequence.')
  return { sequence, circular, ...(name ? { name } : {}), ...(description ? { description } : {}), features, primers }
}
