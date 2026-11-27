// The shape of a cut site as @teselagen/sequence-utils returns it, written down here because the
// incremental pass has to move EVERY positional field and a field it does not know about would be
// left pointing at the old coordinates — a cut drawn at the wrong base, silently.
// Read off a real result (BsaI on a synthetic construct), not from documentation.
export type EnzymeDef = {
  name: string
  site?: string
  forwardRegex?: string
  reverseRegex?: string
  topSnipOffset?: number
  bottomSnipOffset?: number
  isType2S?: boolean
  aliases?: string[]
}

export type Cutsite = {
  id?: string
  name?: string
  start: number
  end: number
  topSnipPosition?: number
  bottomSnipPosition?: number
  topSnipBeforeBottom?: boolean
  overhangBps?: string
  overhangSize?: number
  upstreamTopBeforeBottom?: boolean
  upstreamTopSnip?: number | null
  upstreamBottomSnip?: number | null
  annotationTypePlural?: string
  recognitionSiteRange?: { start: number; end: number }
  forward?: boolean
  restrictionEnzyme?: EnzymeDef
}

export type CutsitesByName = Record<string, Cutsite[]>
