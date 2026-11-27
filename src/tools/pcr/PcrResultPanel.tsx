// The RESULT of a PCR on a construct, as the PCR check shows it: the gel (one lane per possible product), the products with their sizes and primer pairs (size large
// and bold), and the binding sites of every primer with their 3′ positions. ONE definition for both windows that show a PCR: the PCR check (any reaction) and Find PCR
// primers (the chosen pair), where it replaced a gel over all pairs (03.11.2026: better a PCR check for the chosen PCR,
// which integrates the PCR check module into this one completely). It renders its parts one below the other; the host gives them the column.
import { useMemo, type CSSProperties } from 'react'
import { primerFloor, type BindingSite, type PcrResult } from './inSilicoPcr'
import { crossedProductNotes, productsDrawn, productsDrawnNote } from './pcrWorkbench'
import VirtualGel from '../digest/VirtualGel'

export default function PcrResultPanel({ result }: { result: PcrResult }) {
  // NO product is labelled "off-target" (2026-10-11: the decision what is
  // off-target and what is not is left to the user; the window only states which possible products of which
  // length arise). The rule that did it (the shortest product of a pair with several) could not
  // know which product was intended: a primer paired with ITSELF was never marked, and the mark sat on
  // whatever happened to be shortest. Pinned by pcrNoVerdict.test.ts.

  // What is drawn: every product up to MAX_PRODUCTS_DRAWN, else the shortest ones (the result itself holds them all, and the heading counts them all).
  const { drawn, total } = useMemo(() => productsDrawn(result.amplicons), [result.amplicons])

  // Products are listed largest first, the order the bands stand on the gel from the well down (the
  // rule of the digest windows, 2026-10-11).
  const products = useMemo(() => [...drawn].sort((a, b) => b.length - a.length), [drawn])

  // Gel = ONE lane per possible amplicon (a single band each), sorted small→large. Every possible
  // product is laid out separately so a duplicated-binding primer's extra band is its own lane.
  const lanes = useMemo(
    () =>
      drawn.map((a) => ({
        label: `${a.fwdPrimer} + ${a.revPrimer}`,
        fragments: [a.length],
      })),
    // The gel is homogeneous: a second band is already the finding, and the user judges it.
    [drawn],
  )


  const drawnNote = productsDrawnNote(drawn.length, total)
  const crossedNotes = useMemo(() => crossedProductNotes(drawn), [drawn])

  const posLabel = (s: BindingSite) => `${s.pos3}${s.strand === 1 ? ' (fwd)' : ' (rev)'}`

  return (
    <>
      {/* Degenerate primers are SKIPPED, and said so — the 3'-anchored search is exact, and the
          previous code deleted the ambiguous base, shortening the primer and every amplicon
          size computed from it. */}
      {result.degeneratePrimers.length > 0 && <div style={warn}>Not analysed (degenerate bases): {namesOf(result.degeneratePrimers)}</div>}
      {result.shortPrimers.length > 0 && (
        <div style={warn}>
          Not analysed (shorter than {primerFloor(result.k)} nt): {namesOf(result.shortPrimers)}
        </div>
      )}

      {lanes.length > 0 && <VirtualGel lanes={lanes} seqLen={result.templateLen} />}

      <div>
        <div style={sub}>Products {result.amplicons.length ? `(${result.amplicons.length})` : ''}</div>
        {drawnNote && <div style={note}>{drawnNote}</div>}
        {crossedNotes.map((text) => (
          <div key={text} style={note}>
            {text}
          </div>
        ))}
        {result.amplicons.length === 0 ? (
          <div style={note}>No product: no convergent primer pair.</div>
        ) : (
          <table style={table}>
            <thead>
              <tr><th style={th}>Size (bp)</th><th style={th}>Primer pair</th></tr>
            </thead>
            <tbody>
              {products.map((a, i) => (
                <tr key={i}>
                  <td style={{ ...td, ...productSize }}>{a.length}</td>
                  <td style={{ ...td, ...productPair }}>{a.fwdPrimer} + {a.revPrimer}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div>
        <div style={sub}>Binding sites {result.sites.length ? `(${result.sites.length})` : ''}</div>
        {result.sites.length === 0 ? (
          <div style={note}>No binding sites.</div>
        ) : (
          <table style={table}>
            <thead>
              <tr><th style={th}>Primer</th><th style={th}>Sites</th><th style={th}>3′ positions</th></tr>
            </thead>
            <tbody>
              {[...new Set(result.sites.map((s) => s.primer))].map((n) => {
                const s = result.sites.filter((x) => x.primer === n)
                const multi = s.length > 1
                return (
                  <tr key={n}>
                    <td style={{ ...td, fontWeight: 600 }}>{n}</td>
                    <td style={{ ...td, color: multi ? '#E8A33D' : undefined }}>{s.length}{multi ? ' ⚠' : ''}</td>
                    <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{s.map(posLabel).join(', ')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}

/** The names of primers that were not analysed, as many as fit a line. */
const namesOf = (names: readonly string[]) => names.slice(0, 8).join(', ') + (names.length > 8 ? ', …' : '')

const note: CSSProperties = { opacity: 0.6, fontSize: 12 }
const warn: CSSProperties = { background: 'rgba(232,163,61,0.12)', border: '1px solid rgba(232,163,61,0.4)', color: '#f0c987', borderRadius: 4, padding: '8px 10px', fontSize: 12.5, lineHeight: 1.4 }
const sub: CSSProperties = { fontSize: 12, fontWeight: 600, opacity: 0.7, marginBottom: 6 }
const table: CSSProperties = { borderCollapse: 'collapse', width: '100%', fontSize: 13 }
const th: CSSProperties = { textAlign: 'left', padding: '6px 10px', borderBottom: '1px solid rgba(255,255,255,0.15)', opacity: 0.7, fontWeight: 600 }
const td: CSSProperties = { padding: '5px 10px', borderBottom: '1px solid rgba(255,255,255,0.06)' }
// The two things a product is read by: its size, then its primer pair (03.11.2026: Size bold; both larger and bolder, Size above all).
// The 3' positions of the two primers are not repeated per product: the binding sites below state them.
const productSize: CSSProperties = { fontSize: 20, fontWeight: 700, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
const productPair: CSSProperties = { fontSize: 15, fontWeight: 600 }
