// A preview shows the tracks it is about, whatever the window it reads from has switched off (whole-app review 22.11.2026, finding
// enzymes-dialogs-and-panels-01). The decision is `mirroredTracks`; EmbeddedSequenceView dispatches what it returns.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mirroredTracks, sourceShowsTrack } from './embeddedViewTracks'

const asObject = (entries: [string, boolean][]) => Object.fromEntries(entries)

describe('mirroredTracks', () => {
  it('control: the switches of the source window are taken over', () => {
    expect(asObject(mirroredTracks({ features: true, primers: false, translations: false, cutsites: true }))).toEqual({ features: true, primers: false, translations: false, cutsites: true })
  })

  it('"Cut sites" off in the window: the preview still draws the cuts of the enzymes it is given', () => {
    expect(asObject(mirroredTracks({ features: true, cutsites: false }))).toEqual({ features: true, cutsites: true })
  })

  it('"Features" off in the window: a view that draws its marks as features still shows that track, and nothing else changes', () => {
    expect(asObject(mirroredTracks({ features: false, primers: false, cutsites: false }, ['features']))).toEqual({ features: true, primers: false, cutsites: true })
    // without marks the features stay as the window has them
    expect(asObject(mirroredTracks({ features: false, cutsites: true }))).toEqual({ features: false, cutsites: true })
  })

  it('a window that states nothing about a track the view is about: the track is shown', () => {
    expect(asObject(mirroredTracks(undefined, ['features']))).toEqual({ cutsites: true, features: true })
    expect(asObject(mirroredTracks({ primers: true }))).toEqual({ primers: true, cutsites: true })
  })

  it('sourceShowsTrack: shown unless switched off', () => {
    expect(sourceShowsTrack({ features: false }, 'features')).toBe(false)
    expect(sourceShowsTrack({ features: true }, 'features')).toBe(true)
    expect(sourceShowsTrack({}, 'features')).toBe(true)
    expect(sourceShowsTrack(undefined, 'features')).toBe(true)
  })
})

// The components cannot be mounted in a node test (they import OVE); that they USE the decisions above is read from their source.
describe('the components use these decisions', () => {
  const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8')
  const embedded = read('EmbeddedSequenceView.tsx')
  const selection = read('SelectionSequenceView.tsx')

  it('EmbeddedSequenceView mirrors through mirroredTracks and no longer copies every switch', () => {
    expect(embedded).toContain('mirroredTracks(vis,')
    expect(embedded).not.toContain('Object.entries(vis ?? {})')
  })

  it('SelectionSequenceView asks for the feature track when it has marks, and leaves the features of a window that hides them out', () => {
    expect(selection).toContain('showTracks={marksCount > 0 ? FEATURE_TRACK : undefined}')
    expect(selection).toContain("sourceShowsTrack(")
  })

  it('EmbeddedSequenceView takes its editor name from the window it is mounted in', () => {
    expect(embedded).toContain('const viewName = useHostedEditorName(givenName)')
    expect(embedded).toContain('editorName={viewName}')
  })

  it('SelectionSequenceView clips with the shared clipBucket (segments of a join included)', () => {
    expect(selection).toContain("import { clipBucket, type AnnotationBucket } from './clipAnnotations'")
    expect(selection).not.toContain('function clipBucket')
  })
})
