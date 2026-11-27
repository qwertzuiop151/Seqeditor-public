// The lab's FastDigest kit as a CATALOGUE: which shelf number each enzyme is, and which name the
// user's own sheet calls it by.
//
// Source of truth: src/fixtures/enzymes/FastDigest_ThermoFisher_lab-stock.csv, the sheet the user
// supplied. `labStockCatalog.test.ts` re-parses that CSV and fails when the two drift apart, so the
// kit is updated by editing the CSV and letting the test say what changed — never by hand here.
//
// Two facts come out of the sheet, and both are things the app could not say before:
//
//  1. THE NUMBER (issue #70). Every row carries the number on the tube ("DraI;593"). It is what the
//     user reaches for at the freezer, so wherever the app names an enzyme it should be able to say
//     which tube that is.
//
//  2. THE NAME THE USER USES (issue #69). The sheet lists an enzyme under BOTH of its names when it
//     has two — `AccI (XmiI)` and `XmiI (AccI)` — and gives them the SAME number, because they are
//     one tube. That makes the number an isoschizomer-group id straight from the user's own data,
//     and a far better one than a guess: 144 rows, 146 names, 103 numbers.
//
// The catalogue deliberately holds the SHEET's spellings, not the library's. Those mostly agree;
// where they do not, the sheet wins for display, because that is what is printed on the box.

/** name (as the sheet spells it) → the kit number shared by every name on that tube. */
const CATALOG: ReadonlyArray<readonly [string, number]> = [
  ['AatII', 546],
  ['Acc65I', 547],
  ['AccI', 501],
  ['AciI', 548],
  ['AdeI', 539],
  ['AgeI', 549],
  ['AhdI', 582],
  ['AluI', 550],
  ['Alw44I', 563],
  ['AlwNI', 596],
  ['ApaI', 502],
  ['ApaLI', 563],
  ['AscI', 534],
  ['AseI', 561],
  ['AvaI', 503],
  ['AvaII', 504],
  ['BamHI', 505],
  ['BclI', 540],
  ['BcuI', 527],
  ['BfmI', 545],
  ['BglI', 506],
  ['BglII', 507],
  ['BlpI', 566],
  ['BpiI', 580],
  ['Bpu1102I', 566],
  ['BsaAI', 541],
  ['BsaI', 584],
  ['BseGI', 600],
  ['BshNI', 577],
  ['BshTI', 549],
  ['BsmI', 603],
  ['Bsp119I', 599],
  ['Bsp1407I', 597],
  ['Bsp143I', 544],
  ['BspHI', 594],
  ['BspLI', 595],
  ['BspOI', 588],
  ['BspTI', 601],
  ['Bst1107I', 602],
  ['BstNI', 535],
  ['BstXI', 567],
  ['BstZ17I', 602],
  ['Bsu15I', 508],
  ['Bsu36I', 551],
  ['BsuRI', 513],
  ['CaiI', 596],
  ['ClaI', 508],
  ['CpoI', 571],
  ['CsiI', 579],
  ['DdeI', 509],
  ['DpnI', 538],
  ['DraI', 593],
  ['DraIII', 539],
  ['Eam1105I', 582],
  ['Ecl136II', 552],
  ['Eco130I', 531],
  ['Eco147I', 530],
  ['Eco31I', 584],
  ['Eco32I', 511],
  ['Eco47I', 504],
  ['Eco47III', 591],
  ['Eco52I', 564],
  ['Eco72I', 556],
  ['Eco81I', 551],
  ['Eco88I', 503],
  ['Eco91I', 512],
  ['EcoNI', 572],
  ['EcoRI', 510],
  ['EcoRV', 511],
  ['EheI', 583],
  ['Esp3I', 574],
  ['FspI', 553],
  ['HaeIII', 513],
  ['Hin1II', 590],
  ['HincII', 514],
  ['HindIII', 515],
  ['HpaI', 554],
  ['HpaII', 570],
  ['HpyF3I', 509],
  ['KflI', 557],
  ['Kpn2I', 586],
  ['KpnI', 537],
  ['KspAI', 554],
  ['LguI', 581],
  ['MauBI', 587],
  ['MfeI', 555],
  ['MluI', 542],
  ['MnlI', 516],
  ['Mph1103I', 559],
  ['MreI', 578],
  ['MseI', 569],
  ['MspI', 592],
  ['MssI', 575],
  ['MunI', 555],
  ['Mva1269I', 603],
  ['MvaI', 535],
  ['NaeI', 568],
  ['NcoI', 517],
  ['NdeI', 518],
  ['NheI', 519],
  ['NotI', 520],
  ['NruI', 562],
  ['NsbI', 553],
  ['NsiI', 559],
  ['NspI', 560],
  ['PacI', 573],
  ['PaeI', 528],
  ['PagI', 594],
  ['PdiI', 568],
  ['PdmI', 589],
  ['Pfl23II', 598],
  ['PfoI', 536],
  ['PmeI', 575],
  ['PmlI', 556],
  ['Ppu21I', 541],
  ['PstI', 521],
  ['PvuI', 522],
  ['PvuII', 523],
  ['RruI', 562],
  ['RsaI', 543],
  ['RsrII', 571],
  ['SacI', 524],
  ['SalI', 525],
  ['SanDI', 557],
  ['SaqAI', 569],
  ['Sau3AIm', 544],
  ['SbfI', 576],
  ['ScaI', 565],
  ['SdaI', 576],
  ['SfaAI', 585],
  ['SfcI', 545],
  ['SfiI', 558],
  ['SfoI', 583],
  ['SgsI', 534],
  ['SmaI', 526],
  ['SpeI', 527],
  ['SphI', 528],
  ['SsiI', 548],
  ['SspI', 529],
  ['StuI', 530],
  ['StyI', 531],
  ['VspI', 561],
  ['XagI', 572],
  ['XbaI', 532],
  ['XhoI', 533],
  ['XmiI', 501],
]

const BY_NAME: ReadonlyMap<string, { name: string; nr: number }> = new Map(
  CATALOG.map(([name, nr]) => [name.toLowerCase(), { name, nr }]),
)

/** The kit numbers in sheet order per number, so a tube can name all of its enzymes. */
const BY_NUMBER: ReadonlyMap<number, string[]> = (() => {
  const out = new Map<number, string[]>()
  for (const [name, nr] of CATALOG) {
    const list = out.get(nr) ?? []
    list.push(name)
    out.set(nr, list)
  }
  return out
})()

/** Every name on the kit sheet, in the sheet's own spelling. */
export const LAB_STOCK_CATALOG_NAMES: readonly string[] = CATALOG.map(([name]) => name)

/** The kit ("FastDigest") number for an enzyme, or undefined when the lab does not stock it. */
export function labStockNumber(enzymeName: string | undefined): number | undefined {
  if (!enzymeName) return undefined
  return BY_NAME.get(enzymeName.trim().toLowerCase())?.nr
}

/** True when this enzyme is on the kit sheet (under this spelling). */
export function isLabStock(enzymeName: string | undefined): boolean {
  return labStockNumber(enzymeName) !== undefined
}

/** The sheet's spelling of a name it knows (e.g. 'BSAI' → 'BsaI'), else undefined. */
export function labStockSpelling(enzymeName: string | undefined): string | undefined {
  if (!enzymeName) return undefined
  return BY_NAME.get(enzymeName.trim().toLowerCase())?.name
}

/**
 * Every name the sheet gives the tube this enzyme is on — i.e. the isoschizomers the USER's own
 * list treats as one thing. `['AccI', 'XmiI']` for either of them; `[]` for an enzyme not stocked.
 */
export function labStockTubeNames(enzymeName: string | undefined): readonly string[] {
  const nr = labStockNumber(enzymeName)
  return nr === undefined ? [] : (BY_NUMBER.get(nr) ?? [])
}
