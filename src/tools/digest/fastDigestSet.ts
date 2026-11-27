// The enzyme set the Digest Planner searches over.
//
// It used to be the 65 names DigestPrediction curated (digestion_app.py l.116-145, ported verbatim
// and kept below as FASTDIGEST_ALL). Since 2026-07-27 the default is the LAB'S OWN KIT instead —
// the digest planner includes every enzyme of the lab's list. The script's selection was a
// subset of what the lab owns, so enzymes sitting in the freezer were never proposed.
//
// Names are resolved against our enzyme universe (sequence-utils + custom) at runtime; any name our
// set lacks is skipped.
import { getAllEnzymeDefs } from '../../enzymes/enzymeData'
import { getCustomEnzymes } from '../../enzymes/enzymeStorage'
import { LAB_STOCK_CATALOG_NAMES, labStockNumber } from '../../enzymes/labStockCatalog'
import type { Enzyme } from '../../enzymes/enzymeTypes'

const FASTDIGEST_6BASE = [
  'EcoRI', 'HindIII', 'BamHI', 'XbaI', 'SalI', 'PstI',
  'KpnI', 'XhoI', 'SmaI', 'NdeI', 'BglII', 'EcoRV',
  'NcoI', 'NheI', 'SphI', 'SacI', 'ClaI',
  'ScaI', 'PvuI', 'PvuII', 'ApaI', 'MluI', 'SpeI',
  'NsiI', 'MfeI', 'AgeI', 'BspHI', 'BclI', 'BstXI',
  'SfiI', 'SbfI', 'StuI', 'HpaI', 'NruI', 'BglI',
  'ApaLI', 'AccI', 'Acc65I', 'AvaI', 'BsaI', 'NaeI',
  'SspI', 'StyI', 'HincII', 'BsmI', 'EcoNI', 'DraIII',
]
const FASTDIGEST_8BASE = ['AscI', 'NotI', 'PacI', 'PmeI']
const FASTDIGEST_4BASE = [
  'AluI', 'DpnI', 'DraI', 'HaeIII', 'HinfI',
  'MspI', 'HpaII', 'RsaI', 'TaqI', 'MboI', 'MseI',
  'DdeI', 'MnlI', 'NspI',
]
/** The original DigestPrediction selection. No longer the default; exported so it can be asked for. */
export const FASTDIGEST_ALL = [...FASTDIGEST_6BASE, ...FASTDIGEST_8BASE, ...FASTDIGEST_4BASE]

// The dam/dcm methylation sets that used to sit here moved to `src/enzymes/methylation.ts` and are
// now actually SHOWN (they were curated here and read by nobody, while the planner happily proposed
// dam-blocked enzymes). They belong with the enzymes, not with this tool: the "enzymes cutting
// here" dialog needs them too. ClaI was also reclassified there from "blocked" to
// context-dependent, which is what it actually is.

/**
 * ONE enzyme per tube on the lab's kit sheet — the set the digest planner searches (
 * 2026-07-27: every enzyme of the lab's list).
 *
 * "All enzymes from my list" is 103, not 146 and not 143. The sheet names each tube twice when it
 * has two names, and both names resolve to SEPARATE entries in our enzyme universe: measured, 40 of
 * the 103 tubes come back as a pair with identical recognition site AND identical cut offset
 * (AccI/XmiI are both `gtmkac|2`, AgeI/BshTI both `accggt|1`). Searching over every resolved name
 * would let the planner propose "AccI + XmiI" as a DOUBLE digest — one tube pipetted twice, sold as
 * two enzymes. That is a wrong answer that looks like a good one, so the set is collapsed by tube
 * number, which is the sheet's own identity for "this is one bottle".
 *
 * The representative is the sheet's first spelling for that tube: deterministic, and it is what is
 * printed on the box.
 */
function labKitEnzymeNames(): string[] {
  const seen = new Set<number>()
  const out: string[] = []
  for (const name of LAB_STOCK_CATALOG_NAMES) {
    const nr = labStockNumber(name)
    if (nr === undefined || seen.has(nr)) continue
    seen.add(nr)
    out.push(name)
  }
  return out
}

/**
 * Resolve enzyme names to defs present in our universe (unknowns skipped).
 *
 * The DEFAULT is now the lab's whole kit (103 tubes), not the 47+4+14 = 65 names ported from
 * DigestPrediction. Those 65 were the original script's curated selection; the kit sheet is what is
 * actually in this freezer, and enzymes the user owns were never being proposed. `FASTDIGEST_ALL`
 * is kept and still exported for anyone who wants the original script's set explicitly.
 */
export function fastDigestEnzymeDefs(names: string[] = labKitEnzymeNames()): Enzyme[] {
  const universe = getAllEnzymeDefs(getCustomEnzymes())
  const byName = new Map(universe.map((e) => [String(e.name).toLowerCase(), e]))
  const defs: Enzyme[] = []
  const seenSite = new Set<string>()
  for (const name of names) {
    const def = byName.get(name.toLowerCase())
    if (!def) continue
    // Belt and braces against the same trap arriving through a CALLER's list: two enzymes that cut
    // identically are one reagent, and a "double digest" of them is not a digest.
    const key = `${def.site}|${def.topSnipOffset}|${def.bottomSnipOffset}`
    if (seenSite.has(key)) continue
    seenSite.add(key)
    defs.push(def)
  }
  return defs
}
