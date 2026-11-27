// Load a nucleotide record from NCBI by its accession (2026-10-14: NCBI sequences are
// downloaded directly by their ID, e.g. the tobacco genome).
//
// E-utilities efetch, `rettype=gbwithparts`: the GenBank flat file WITH its features and sequence
// (plain `gb` leaves the sequence out of large records and refers to parts instead). The text then
// takes the same route as a file from disk (`parseSequenceFile`), so a downloaded record and an
// opened one cannot diverge.
//
// Fetched from the renderer: efetch answers with `Access-Control-Allow-Origin: *` (measured), and
// the app already talks to api.github.com this way from the institute network (feedback.ts).

const EFETCH = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi'

// Accession shapes of the INSDC databases and RefSeq, optionally with a version (".2"):
//   RefSeq            NC_001879, NZ_CP012345, NZ_ABCD01000001
//   GenBank/ENA/DDBJ  X12345 (1+5), KF718964 (2+6), MN908947, AB12345678 (2+8)
//   WGS / TSA         ABCD01000001 (4+8..10), ABCDEF010000001 (6+9..11)
const ACCESSION_PATTERNS = [
  /^[A-Z]{2}_[A-Z]{0,4}\d{5,}(\.\d+)?$/,
  /^[A-Z]\d{5}(\.\d+)?$/,
  /^[A-Z]{2}\d{6}(\.\d+)?$/,
  /^[A-Z]{2}\d{8}(\.\d+)?$/,
  /^[A-Z]{4}\d{8,10}(\.\d+)?$/,
  /^[A-Z]{6}\d{9,11}(\.\d+)?$/,
]

/** PURE: the typed text as an accession (upper-cased, trimmed), or null when it does not have the
 *  shape of one. Construct names such as "pDC044" or "pMP116" do not. */
export function parseAccession(query: string): string | null {
  const q = query.trim().toUpperCase()
  return ACCESSION_PATTERNS.some((re) => re.test(q)) ? q : null
}

/** PURE: the efetch URL for one accession. */
export function efetchUrl(accession: string): string {
  const params = new URLSearchParams({ db: 'nuccore', id: accession, rettype: 'gbwithparts', retmode: 'text' })
  return `${EFETCH}?${params.toString()}`
}

/** PURE: the file name a downloaded record gets — its VERSION line (accession.version), so a
 *  record fetched without a version still names which one it is. */
export function ncbiFileName(accession: string, genbankText: string): string {
  const version = /^VERSION\s+(\S+)/m.exec(genbankText)?.[1]
  return `${version || accession}.gb`
}

/** Download one record as a File, ready for the normal open route. Throws with a message that
 *  names what failed: no such record, or no answer from NCBI. */
export async function fetchNcbiRecord(accession: string): Promise<File> {
  let res: Response
  try {
    res = await fetch(efetchUrl(accession))
  } catch {
    throw new Error('NCBI could not be reached.')
  }
  const text = await res.text()
  // An unknown accession comes back as HTTP 400 with an error line, not as a GenBank record.
  if (!res.ok || !text.trimStart().startsWith('LOCUS')) {
    throw new Error(res.status === 400 || res.ok ? `No NCBI nucleotide record ${accession}.` : `NCBI answered with HTTP ${res.status}.`)
  }
  return new File([text], ncbiFileName(accession, text), { type: 'text/plain' })
}
