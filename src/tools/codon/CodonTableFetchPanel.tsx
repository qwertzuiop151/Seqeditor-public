// Inline panel in the Codon optimization window to search and download organism codon-usage tables from FDA HIVE-CUTs / CoCoPUTs
// by organism keyword or NCBI TaxID, across nuclear/genomic, mitochondrion, chloroplast, and plastid compartments.
import { useState, type CSSProperties, type FormEvent } from 'react'
import { segmentButtonClass } from '../../ui/segmentButton'
import { formatNumber } from '../../util/formatNumber'
import {
  CODON_COMPARTMENTS,
  MIN_SPECIES_QUERY_LEN,
  fetchCocoputsTable,
  searchCocoputsSpecies,
  type CocoputsSpeciesHit,
  type CodonCompartment,
  type FetchedCodonTable,
} from './cocoputsFetch'
import { saveCustomCodonTable } from './customCodonTables'

export default function CodonTableFetchPanel({
  onAdded,
  onClose,
}: {
  onAdded: (entry: FetchedCodonTable) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [compartment, setCompartment] = useState<CodonCompartment>('genomic')
  const [searching, setSearching] = useState(false)
  const [loadingTaxid, setLoadingTaxid] = useState<string | null>(null)
  const [hits, setHits] = useState<CocoputsSpeciesHit[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const trimmed = query.trim()
  const queryValid = /^\d+$/.test(trimmed) || trimmed.length >= MIN_SPECIES_QUERY_LEN
  const searchBlockedReason = queryValid ? undefined : `Enter at least ${MIN_SPECIES_QUERY_LEN} characters of an organism name or a numeric NCBI TaxID.`

  const runSearch = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!queryValid || searching) return
    setSearching(true)
    setError(null)
    setHits(null)
    try {
      const found = await searchCocoputsSpecies(trimmed, compartment)
      setHits(found)
    } catch (err) {
      setError((err as Error).message || 'Could not query FDA CoCoPUTs.')
    } finally {
      setSearching(false)
    }
  }

  const pickHit = async (hit: CocoputsSpeciesHit) => {
    if (loadingTaxid) return
    setLoadingTaxid(hit.taxid)
    setError(null)
    try {
      const downloaded = await fetchCocoputsTable(hit)
      saveCustomCodonTable(downloaded)
      window.toastr?.success(
        `${downloaded.label}: ${formatNumber(downloaded.nCds)} CDS, ${formatNumber(downloaded.nCodons)} codons (GC ${downloaded.gc.toFixed(1)}%, GC3 ${downloaded.gc3.toFixed(1)}%).`,
        'Codon usage table downloaded',
      )
      onAdded(downloaded)
    } catch (err) {
      setError((err as Error).message || 'Could not download the codon usage table.')
    } finally {
      setLoadingTaxid(null)
    }
  }

  return (
    <div style={panel} data-codon-fetch-panel="">
      <div style={panelHeader}>
        <strong style={{ fontSize: 12 }}>Fetch codon usage table (FDA CoCoPUTs)</strong>
        <button type="button" className="bp3-button bp3-small" onClick={onClose}>
          Close
        </button>
      </div>

      <form onSubmit={(e) => void runSearch(e)} style={searchRow}>
        <input
          type="text"
          className="bp3-input bp3-small"
          aria-label="Organism name or NCBI TaxID"
          placeholder="Organism name or TaxID (e.g. Arabidopsis, Escherichia coli)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: 320 }}
          autoFocus
        />
        <div className="bp3-button-group bp3-small" role="radiogroup" aria-label="Compartment">
          {CODON_COMPARTMENTS.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={compartment === c.id}
              className={segmentButtonClass(compartment === c.id)}
              onClick={() => {
                setCompartment(c.id)
                setHits(null)
                setError(null)
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
        <button
          type="submit"
          className="bp3-button bp3-small"
          disabled={!queryValid || searching || !!loadingTaxid}
          title={searchBlockedReason}
        >
          {searching ? 'Searching…' : 'Search'}
        </button>
      </form>

      {error && <div style={errBox}>{error}</div>}

      {hits && hits.length === 0 && (
        <div style={mutedLine}>
          No {CODON_COMPARTMENTS.find((c) => c.id === compartment)?.shortLabel ?? compartment} codon usage table matched &ldquo;{trimmed}&rdquo; in FDA CoCoPUTs.
        </div>
      )}

      {hits && hits.length > 0 && (
        <div style={resultsList} data-codon-fetch-results="">
          {hits.map((h) => {
            const busy = loadingTaxid === h.taxid
            return (
              <div key={`${h.taxid}:${h.compartment}`} style={resultRow}>
                <span style={{ fontWeight: 500 }}>{h.name}</span>
                <span style={metaTag}>TaxID {h.taxid}</span>
                <span style={metaTag}>{h.source}</span>
                <button
                  type="button"
                  className="bp3-button bp3-small"
                  disabled={!!loadingTaxid}
                  onClick={() => void pickHit(h)}
                >
                  {busy ? 'Downloading…' : 'Use table'}
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

const panel: CSSProperties = {
  margin: '0 12px 10px',
  padding: '10px 12px',
  background: '#161b22',
  border: '1px solid rgba(255,255,255,0.14)',
  borderRadius: 6,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
}
const panelHeader: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
}
const searchRow: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 8,
}
const errBox: CSSProperties = {
  fontSize: 12,
  color: '#e4a15c',
  background: 'rgba(228,161,92,0.10)',
  border: '1px solid rgba(228,161,92,0.35)',
  borderRadius: 4,
  padding: '6px 9px',
}
const mutedLine: CSSProperties = { fontSize: 12, opacity: 0.7 }
const resultsList: CSSProperties = {
  maxHeight: 220,
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  paddingTop: 2,
}
const resultRow: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 8,
  padding: '4px 6px',
  borderRadius: 4,
  background: 'rgba(255,255,255,0.03)',
  fontSize: 13,
}
const metaTag: CSSProperties = {
  fontSize: 11,
  opacity: 0.65,
  fontVariantNumeric: 'tabular-nums',
}
