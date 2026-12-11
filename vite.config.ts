import { configDefaults, defineConfig } from 'vitest/config'
// `loadEnv` lives in vite, not in vitest's re-export.
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'
import { wheelWatchdog } from './dev/vite-plugin-wheel-watchdog.js'
import { spikeFixtures } from './dev/vite-plugin-spike-fixtures.js'

// OVE + @blueprintjs/icons emit identical inline @font-face blocks twice (Icons16 + Icons20) and
// ship legacy IE8 .eot + redundant .ttf copies alongside .woff. Deduplicating @font-face blocks
// and keeping only woff when woff is present trims ~2 MB from the startup CSS bundle without
// changing any icon or monospace font in Electron/Chromium.
function slimEmbeddedCssFonts(): Plugin {
  return {
    name: 'slim-embedded-css-fonts',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type !== 'asset' || !asset.fileName.endsWith('.css') || typeof asset.source !== 'string') continue
        const seen = new Set<string>()
        asset.source = asset.source.replace(/@font-face\s*\{[^}]+\}/g, (block) => {
          const normalized = block.replace(/\s+/g, ' ').trim()
          if (seen.has(normalized)) return ''
          seen.add(normalized)
          if (!block.includes('data:font/woff')) return block
          // Drop legacy IE8 eot line and redundant ttf fallback when woff is present.
          return block
            .replace(/src:\s*url\("data:application\/vnd\.ms-fontobject[^"]*"\);\s*/g, '')
            .replace(/url\("data:application\/vnd\.ms-fontobject[^"]*"\)[^,;]*,\s*/g, '')
            .replace(/,\s*url\("data:font\/ttf[^"]*"\)\s*format\("truetype"\)/g, '')
        })
      }
    },
  }
}

// App version (from package.json) exposed to the client as __APP_VERSION__ — used in
// FB-28 feedback issues for triage. Read via fs so the config stays plain ESM.
const pkgVersion = JSON.parse(readFileSync('./package.json', 'utf8')).version as string

// A FEEDBACK TOKEN THAT SHIPS WITH THE BUILD (2026-08-31). While the testers are people
// known to the maintainer and would get a token anyway, asking each of them to paste one is setup for no gain:
// the permission is "Issues: write on this one private repo", so the worst a holder can do is write
// — and read — issues. That was weighed, and convenience was chosen.
//
// It comes from `SEQEDITOR_FEEDBACK_TOKEN` in `.env.local` (gitignored) rather than from a constant
// in a source file. The build is identical either way; the difference is that git never sees it.
// That matters for one reason and it is not tidiness: a token committed once stays in the HISTORY
// after it is deleted, and this repo is pushed, cloned by the cloud agent and meant to open up
// later — so removing it would then mean rewriting history, not deleting a line. Rotating the token
// costs a rebuild in both designs, so nothing is lost by keeping it out.
//
// Empty when the file is absent, which is the normal state for anyone cloning: the app then asks
// for a token exactly as before.
// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  define: {
    // a dev build (modules that are not released yet, see src/devModules.ts) says so in its version
    __APP_VERSION__: JSON.stringify(pkgVersion + (process.env.VITE_DEV_MODULES === '1' ? '-dev' : '')),
    __FEEDBACK_TOKEN__: JSON.stringify(loadEnv(mode, process.cwd(), 'SEQEDITOR_').SEQEDITOR_FEEDBACK_TOKEN ?? ''),
  },
  // Relative asset base so the built app loads over Electron's file:// protocol
  // (absolute "/" paths 404 under file://). Harmless for the dev server.
  base: './',
  // wheelWatchdog is dev-only (apply: 'serve') — records live wheel/zoom events
  // to .watchdog/events.log for diagnosing OVE circular-view behavior.
  plugins: [react(), wheelWatchdog(), spikeFixtures(), slimEmbeddedCssFonts()],
  resolve: {
    // Belt-and-suspenders single-React-instance guard (VALID-01) — pairs with the
    // exact react/react-dom 18.3.1 pins + package.json "overrides" block.
    dedupe: ['react', 'react-dom', 'redux', 'react-redux'],
  },
  build: {
    // OVE's bundled Blueprint v3 CSS (@teselagen/ove/ove.css) contains
    // non-standard selectors (e.g. `::after.bp3-active`) that Vite 8's default
    // lightningcss minifier rejects with a hard parse error at build time.
    // Vite 8 (rolldown) does not bundle esbuild, so its minifier isn't available
    // either. This is a throwaway M0 validation build — disable CSS minification
    // entirely so the OVE embed builds without pulling in a new minifier dep.
    cssMinify: false,
  },
  test: {
    environment: 'node',
    // No watch mode — plan/validation runs are one-shot (`vitest run`).
    watch: false,
    // The working copies of agents (`.claude/worktrees/agent-*`, made inside this folder by the harness and left behind with their changes) hold whole copies of src and its tests, without
    // node_modules: a run of the whole suite picked them up and failed on them (01.12.2026). They are never tests of THIS checkout.
    exclude: [...configDefaults.exclude, '**/.claude/**'],
  },
}))
