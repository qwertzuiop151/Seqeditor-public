// A project rule: the product is in scientific English — no German strings in the app. The rule is
// easy to break by accident because the team's own notes, the backlog and the commit messages are
// German, so a tooltip typed while thinking in German ships silently. One had:
// ComparatorView's row tooltip read "Dieses Gel anzeigen" (found in the 2026-07-25 whole-app review).
//
// This checks EVERY string literal outside comments, not just JSX attributes: the second offender
// was `Umgebung: ${ua}` in feedback.ts — text pushed into a GitHub issue body, which an
// attribute-only check walked straight past. Code comments and the .planning docs are deliberately
// NOT checked; those stay German by convention.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const SRC = resolve(__dirname)

/** Words that are unambiguously German — no English word collides with these. */
const GERMAN = [
  'anzeigen', 'auswählen', 'auswaehlen', 'schließen', 'schliessen', 'löschen', 'loeschen',
  'hinzufügen', 'hinzufuegen', 'Datei', 'Dateien', 'Fenster', 'Sequenz', 'Schnittstelle',
  'Dieses', 'Diese', 'Dieser', 'nicht', 'keine', 'Rückgängig', 'Speichern', 'Abbrechen',
  'Bearbeiten', 'Einstellungen', 'Suchen', 'Öffnen', 'oeffnen', 'Umgebung', 'Fehler',
  'wurde', 'werden', 'Eingabe', 'Ausgabe', 'Vorschau',
  // Added after "GitHub-Token (einmalig)" shipped in the feedback dialog (2026-07-25).
  'einmalig', 'Ordner', 'Zeile', 'Spalte', 'Größe', 'Groesse', 'Farbe', 'Länge', 'Laenge',
  'Anzahl', 'ändern', 'aendern', 'erstellen', 'entfernen', 'verwenden', 'zwischen', 'oder',
  'ohne', 'für', 'fuer', 'über', 'ueber', 'kann', 'muss', 'soll', 'sind', 'wird', 'haben',
  'Vorwärts', 'Vorwaerts', 'Rückwärts', 'Rueckwaerts',
  // …and after the JSX-text check immediately turned up three more in the same dialog.
  'Zwischenablage', 'Absenden', 'Sende', 'senden', 'Speichern', 'Laden', 'Neu',
  'Titel', 'Beschreibung', 'Kopiert', 'Kopieren',
]

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p))
    else if (/\.tsx?$/.test(entry) && !entry.includes('.test.')) out.push(p)
  }
  return out
}

/** Strip line and block comments so German prose in comments is not flagged. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
}

function germanIn(text: string): string | undefined {
  return GERMAN.find((w) => new RegExp(`\\b${w}\\b`, 'i').test(text))
}

function scan(files: string[], extract: RegExp): string[] {
  const offenders: string[] = []
  for (const f of files) {
    const src = stripComments(readFileSync(f, 'utf8'))
    let m: RegExpExecArray | null
    extract.lastIndex = 0
    while ((m = extract.exec(src))) {
      const text = m[0]
      const hit = germanIn(text)
      if (hit) {
        const line = src.slice(0, m.index).split('\n').length
        offenders.push(`${f.slice(SRC.length + 1)}:${line} — ${text.trim().slice(0, 70)} (German: "${hit}")`)
      }
    }
  }
  return offenders
}

describe('shipped UI strings are English', () => {
  const files = sourceFiles(SRC)

  it('no German word appears in any user-facing string literal', () => {
    // Every string / template literal of 3+ chars, outside comments — not just JSX attributes.
    expect(scan(files, /(?<![A-Za-z0-9_])("[^"\n]{3,}"|'[^'\n]{3,}'|`[^`\n]{3,}`)/g)).toEqual([])
  })

  // The literal-only check above walked straight past `<button>… GitHub-Token (einmalig)</button>`,
  // which shipped in the feedback dialog: JSX TEXT is not a string literal. Plain text between
  // tags is exactly as user-facing, so it is checked too.
  it('no German word appears in JSX text content', () => {
    expect(scan(files.filter((f) => f.endsWith('.tsx')), />[^<>{}]{3,}</g)).toEqual([])
  })
})
