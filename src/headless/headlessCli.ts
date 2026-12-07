// The command line of the harness: `seqeditor-headless <operation> [request.json | -] [--text] [--compact]`. The answer is one JSON document on stdout; the exit code says how it went
// (0 ok, 1 a right request answered "no", 2 a wrong request, 3 the harness stopped). Nothing but the answer is written to stdout; notices of the runtime go to stderr.
import { readFileSync } from 'node:fs'
import { EXIT_BAD_REQUEST, answerError, exitCodeOf, type HeadlessAnswer } from './headlessContract'
import { pathOfRequest } from './headlessEnvironment'
import { operations, runOperation } from './headlessApi'
import { textOfAnswer } from './headlessText'

const USAGE = `usage: seqeditor-headless <operation> [<request.json> | -] [--text] [--compact]
  <operation>   one of: ${operations.map((o) => o.name).join(', ')}
  <request.json>  the request as a JSON file, or - for standard input (operations that take no request need none)
  --text        a short readable form of the answer instead of the JSON
  --compact     the JSON on one line
exit codes: 0 ok, 1 no result (the request was right), 2 wrong request, 3 the harness stopped
start with: seqeditor-headless info`

function readRequestText(source: string): string {
  return source === '-' ? readFileSync(0, 'utf8') : readFileSync(pathOfRequest(source), 'utf8')
}

/** Runs the command line. Returns the exit code; the answer has been written to stdout when it returns. */
export async function main(argv: string[]): Promise<number> {
  const flags = new Set(argv.filter((a) => a.startsWith('--')))
  const words = argv.filter((a) => !a.startsWith('--'))
  const unknownFlag = [...flags].find((f) => !['--text', '--compact', '--help'].includes(f))
  if (flags.has('--help') || words.length === 0) {
    process.stdout.write(USAGE + '\n')
    return words.length === 0 && !flags.has('--help') ? EXIT_BAD_REQUEST : 0
  }
  const [name, source] = words
  let answer: HeadlessAnswer
  if (unknownFlag) {
    answer = answerError(name, { kind: 'bad-request', message: `unknown option ${unknownFlag}` })
  } else if (words.length > 2) {
    answer = answerError(name, { kind: 'bad-request', message: `one request file at most; got ${words.length - 1} arguments after the operation` })
  } else {
    let request: unknown
    let failure: HeadlessAnswer | null = null
    if (source !== undefined) {
      try {
        request = JSON.parse(readRequestText(source))
      } catch (e) {
        const code = (e as NodeJS.ErrnoException)?.code
        failure = answerError(name, code === 'ENOENT' ? { kind: 'file-not-found', message: `request file not found: ${source}` } : { kind: 'invalid-json', message: `the request is not readable JSON: ${e instanceof Error ? e.message : String(e)}` })
      }
    }
    answer = failure ?? (await runOperation(name, request))
  }
  const out = flags.has('--text') ? textOfAnswer(answer) : JSON.stringify(answer, null, flags.has('--compact') ? undefined : 2)
  await new Promise<void>((done) => process.stdout.write(out + '\n', () => done()))
  return exitCodeOf(answer)
}
