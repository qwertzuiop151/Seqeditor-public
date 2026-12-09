// THE way in for a user who has not chosen the plasmid folder yet, wherever a window cannot work without the folder (the start screen
// since issue #141; the Search library window since UI prototype F5/D2, 28.11.2026, where an empty table, a tiny "No folder selected." at
// the far right and a large focused query field invited typing into a search that could find nothing). One definition, so the wording
// and the look cannot drift between the places.
//
// UI prototype G1: a data-link button ("Add plasmid folder…", folder-plus icon). Wherever it is shown, adding the folder IS the one next
// step (nothing else works without it), so it is blue, not gold (#61 wins). Also the empty state of the Golden Gate window, whose folder is a set
// of its own (the kit's plasmids, never the general plasmid folder): that window says so in the label (`what="kit folder"`) and `title` says which
// folder that is.
import DataLinkButton from '../ui/DataLinkButton'

const DEFAULT_TITLE = 'Select the folder that contains the constructs; subfolders are included'

export default function ChooseFolderButton({ onChoose, large = false, title = DEFAULT_TITLE, what = 'plasmid folder', dataTour }: { onChoose: () => void; large?: boolean; title?: string; what?: string; dataTour?: string }) {
  return <DataLinkButton what={what} next size={large ? 'large' : 'normal'} onClick={onChoose} title={title} dataTour={dataTour} />
}
