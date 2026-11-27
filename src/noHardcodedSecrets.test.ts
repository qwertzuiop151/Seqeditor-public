// No credential is ever compiled into this app.
//
// The feedback button files a GitHub issue directly, so a token has to exist somewhere — and the
// tempting shortcut is to put one in the source "just for now" so nobody has to set it up. That
// token would then sit in every shipped .exe, readable with a text editor by anyone the file is
// passed to, and revoking it would break the build for everyone. The design instead asks each user
// for a FINE-GRAINED PAT with `Issues: write` on this one repository, kept in that machine's local
// storage (`seqeditor.githubToken.v1`) and never in the bundle.
//
// This exists because "it is not hardcoded" is a claim that decays silently: nothing about adding a
// constant to feedback.ts would fail a test, and the failure would be invisible until the .exe was
// already at the institute.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const SRC = resolve(__dirname)
const ROOT = resolve(__dirname, '..')

function filesUnder(dir: string, keep: (name: string) => boolean): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    if (statSync(p).isDirectory()) out.push(...filesUnder(p, keep))
    else if (keep(entry)) out.push(p)
  }
  return out
}

/**
 * A REAL token, not a placeholder. GitHub's prefixes are followed by a long random tail
 * (`github_pat_` ~82 chars, the classic `ghp_` 36), so the length is what separates a credential
 * from the `github_pat_…` hint the dialog shows in its input. Matching the prefix alone would fire
 * on that hint and the guard would be switched off within a day.
 */
const TOKEN = /(ghp_|gho_|ghs_|ghu_|ghr_)[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}/

describe('no credential is compiled into the app', () => {
  it('no GitHub token anywhere in src/ or electron/', () => {
    const files = [
      ...filesUnder(SRC, (n) => /\.(ts|tsx|css|json)$/.test(n)),
      ...filesUnder(join(ROOT, 'electron'), (n) => /\.(cjs|js|json)$/.test(n)),
    ]
    const offenders = files
      .filter((f) => TOKEN.test(readFileSync(f, 'utf8')))
      .map((f) => `src/${relative(SRC, f).split(sep).join('/')}`)
    expect(offenders).toEqual([])
  })

  // THE BUNDLE MAY CARRY ONE, AND ONLY FROM `.env.local`. It was decided on 2026-08-31 to ship a
  // token while the testers are known people: the permission is "Issues: write" on one
  // repo, so a holder can write and read issues and nothing else, and asking each of them to paste
  // a token is setup for no gain. What this still forbids is the source constant — because a token
  // committed once survives its own deletion in the HISTORY, and this repo is pushed, cloned by the
  // cloud agent, and meant to open up later.
  //
  // So the check is conditional on where it came from, not on whether it is there.
  it('a token in the built bundle comes from .env.local, never from a source file', () => {
    const dist = join(ROOT, 'dist', 'assets')
    if (!existsSync(dist)) return
    const shipped = filesUnder(dist, (n) => /\.(js|css)$/.test(n)).some((f) => TOKEN.test(readFileSync(f, 'utf8')))
    if (!shipped) return
    // It is in the build, so it must be configured — and the source sweep above has already run,
    // which is what proves it did not come from a checked-in constant.
    const env = join(ROOT, '.env.local')
    expect(existsSync(env), 'the bundle carries a token but .env.local does not exist').toBe(true)
    expect(readFileSync(env, 'utf8')).toMatch(/SEQEDITOR_FEEDBACK_TOKEN\s*=/)
  })

  it('.env.local can never be committed', () => {
    const ignored = readFileSync(join(ROOT, '.gitignore'), 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
    expect(ignored).toContain('.env.local')
    expect(ignored).toContain('.env')
  })

  it('the token is read from local storage, and asks for the narrowest scope there is', () => {
    const feedback = readFileSync(join(SRC, 'feedback/feedback.ts'), 'utf8')
    // Storage, not a constant: the key is the only place a token may live.
    expect(feedback).toContain("const TOKEN_KEY = 'seqeditor.githubToken.v1'")
    expect(feedback).toMatch(/getFeedbackToken[\s\S]{0,120}readString\(TOKEN_KEY/)
    // …and no default value that would ship one.
    expect(feedback).toMatch(/readString\(TOKEN_KEY, ''\)/)

    // What the user is told to create. "Issues: write on this repository" is the whole permission;
    // a wider scope on a leaked token would reach the code, not just the issue tracker.
    const dialog = readFileSync(join(SRC, 'workspace/FeedbackDialog.tsx'), 'utf8')
    expect(dialog).toMatch(/fine-grained PAT/i)
    expect(dialog).toMatch(/Issues: write/)
    // And that it is stored in the clear, which is the part a user needs to weigh.
    expect(dialog).toMatch(/unencrypted/i)
  })
})
