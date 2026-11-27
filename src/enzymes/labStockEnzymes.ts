// The enzymes this lab actually has on the shelf — the Thermo Fisher FastDigest kit.
//
// WHY THIS EXISTS: the app enumerated only `defaultEnzymesByName` from @teselagen/sequence-utils,
// which is 267 entries. The library ALSO ships `aliasedEnzymesByName` with 3732, and the 267 are
// not a curated subset of them: 86 of the 143 enzymes in the lab's own kit — AgeI, Acc65I, BclI,
// AciI, Esp3I, RsaI, HpaII, NsiI among them — exist only in the big list. Searching for an enzyme
// that is physically in the freezer found nothing.
//
// Deliberately NOT "just enumerate all 3732": that list is largely isoschizomers of the same few
// sites, and a checklist of 3732 names is not a tool. The kit is the set the user actually works
// with, so it is the set worth adding.
//
// This is a STOCK list, not an enzyme class: it says which bottles exist, which is a fact about
// this lab rather than about biology, and it privileges no kind of enzyme.
//
// Source of truth: src/fixtures/enzymes/FastDigest_ThermoFisher_lab-stock.csv. The names below are
// the resolved library keys; `labStockEnzymes.test.ts` re-parses that CSV and fails when the two
// drift apart — so updating the kit means editing the CSV and letting the test say what changed.

/** Enzyme names from the lab's FastDigest kit, resolved against the library and de-duplicated. */
export const LAB_STOCK_ENZYME_NAMES: readonly string[] = [
  "AatII", "Acc65I", "AccI", "AciI", "AdeI", "AgeI",
  "AhdI", "AluI", "Alw44I", "AlwNI", "ApaI", "ApaLI",
  "AscI", "AseI", "AvaI", "AvaII", "BamHI", "BclI",
  "BcuI", "BfmI", "BglI", "BglII", "BlpI", "BpiI",
  "Bpu1102I", "BsaAI", "BsaI", "BseGI", "BshNI", "BshTI",
  "BsmI", "Bsp119I", "Bsp1407I", "Bsp143I", "BspHI", "BspLI",
  "BspOI", "BspTI", "Bst1107I", "BstNI", "BstXI", "BstZ17I",
  "Bsu15I", "Bsu36I", "BsuRI", "CaiI", "ClaI", "CpoI",
  "CsiI", "DdeI", "DpnI", "DraI", "DraIII", "Eam1105I",
  "Ecl136II", "Eco130I", "Eco147I", "Eco31I", "Eco32I", "Eco47I",
  "Eco47III", "Eco52I", "Eco72I", "Eco81I", "Eco88I", "Eco91I",
  "EcoNI", "EcoRI", "EcoRV", "EheI", "Esp3I", "FspI",
  "Hin1II", "HincII", "HindIII", "HpaI", "HpaII", "HpyF3I",
  "KflI", "Kpn2I", "KpnI", "KspAI", "LguI", "MauBI",
  "MfeI", "MluI", "MnlI", "Mph1103I", "MreI", "MseI",
  "MspI", "MssI", "MunI", "Mva1269I", "MvaI", "NaeI",
  "NcoI", "NdeI", "NheI", "NotI", "NruI", "NsbI",
  "NsiI", "NspI", "PacI", "PaeI", "PagI", "PdiI",
  "PdmI", "Pfl23II", "PfoI", "PmeI", "PmlI", "Ppu21I",
  "PstI", "PvuI", "PvuII", "RruI", "RsaI", "RsrII",
  "SacI", "SalI", "SanDI", "SaqAI", "SbfI", "ScaI",
  "SdaI", "SfaAI", "SfcI", "SfiI", "SgsI", "SmaI",
  "SpeI", "SphI", "SsiI", "SspI", "StuI", "StyI",
  "VspI", "XagI", "XbaI", "XhoI", "XmiI",
]
