// issue #62 — primer melting temperature (Tm) for a selected range, so the status bar can show it while
// designing primers. Nearest-neighbor thermodynamics (SantaLucia 1998 "unified" parameters) with
// salt correction — the primer-design standard, far better than the 2·(A+T)+4·(G+C) rule for real
// oligos. Pure + deterministic so it is unit-testable.
//
// Tm(K) = ΔH·1000 / (ΔS + R·ln(C_T / x)) ; salt-corrected per SantaLucia 1998:
//   ΔS_salt = ΔS + 0.368·(N-1)·ln([Na+])
// Defaults: [Na+] 50 mM, primer strand 0.25 µM, non-self-complementary (x = 4). R = 1.987 cal/mol·K.

// ΔH (kcal/mol), ΔS (cal/mol·K) for all 16 nearest-neighbor dinucleotides (5'→3' top strand).
const NN: Record<string, [number, number]> = {
  AA: [-7.9, -22.2], TT: [-7.9, -22.2],
  AT: [-7.2, -20.4],
  TA: [-7.2, -21.3],
  CA: [-8.5, -22.7], TG: [-8.5, -22.7],
  GT: [-8.4, -22.4], AC: [-8.4, -22.4],
  CT: [-7.8, -21.0], AG: [-7.8, -21.0],
  GA: [-8.2, -22.2], TC: [-8.2, -22.2],
  CG: [-10.6, -27.2],
  GC: [-9.8, -24.4],
  GG: [-8.0, -19.9], CC: [-8.0, -19.9],
}
// Initiation terms by the terminal base pair (G·C vs A·T).
const INIT_GC: [number, number] = [0.1, -2.8]
const INIT_AT: [number, number] = [2.3, 4.1]

const R = 1.987

export interface TmOptions {
  /** Monovalent cation concentration, mol/L (default 50 mM). */
  sodium?: number
  /** Total primer strand concentration, mol/L (default 0.25 µM). */
  primer?: number
}

function clean(seq: string): string {
  return seq.toUpperCase().replace(/U/g, 'T').replace(/[^ACGT]/g, '')
}

/**
 * Nearest-neighbor Tm in °C, or null when the sequence is too short / not usable (needs ≥ 2 clean
 * bases; a stray non-ACGT base is dropped first, so a degenerate/ambiguous primer returns a Tm for
 * its concrete bases rather than throwing).
 */
export function primerTm(seq: string, opts: TmOptions = {}): number | null {
  const s = clean(seq)
  if (s.length < 2) return null
  const sodium = opts.sodium ?? 0.05
  const primer = opts.primer ?? 0.25e-6

  let dH = 0
  let dS = 0
  for (let i = 0; i < s.length - 1; i++) {
    const nn = NN[s.slice(i, i + 2)]
    if (!nn) return null
    dH += nn[0]
    dS += nn[1]
  }
  for (const end of [s[0], s[s.length - 1]]) {
    const [h, sv] = end === 'G' || end === 'C' ? INIT_GC : INIT_AT
    dH += h
    dS += sv
  }
  // Salt correction on entropy (SantaLucia 1998).
  dS += 0.368 * (s.length - 1) * Math.log(sodium)
  // Non-self-complementary duplex: x = 4.
  const tmK = (dH * 1000) / (dS + R * Math.log(primer / 4))
  const tmC = tmK - 273.15
  return Number.isFinite(tmC) ? tmC : null
}
