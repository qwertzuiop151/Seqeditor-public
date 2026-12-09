// THE button through which the user's own data comes into the app (UI prototype G1, 28.11.2026; the user's prototype item, judged in the
// tour, not yet a rule): add a folder, add reads, add an oligo table, open a file, link an Excel list.
//
// ONE look and ONE wording pattern, defined here and nowhere else:
//   · gold (`app-data-link`, colours in src/ui/chromeColors.ts and src/index.css), with the folder-plus icon (`bp3-icon-folder-new`);
//   · the label is "Add …" ("Add folder…", "Add reads…", "Add oligo table…"); pass only what is added: `what="reads"`.
//   · BLUE WINS: when adding this data is the module's ONE next required step, pass `next` and the button is the blue
//     primary button, keeping the icon and the "Add …" label. Gold is for the moments the data can be added but something else is next.
//   · USEFULNESS WINS OVER GOLD (the user on the prototype 28.11.2026: "Add file" looked more prominent than finding a
//     construct by typing its name, which is much more practical): the gold FILL is the invitation while the data link is still MISSING
//     (no folder, no reads, no list). Once it exists, pass `linked`: the button takes the normal button look and keeps only the
//     folder-plus ICON in gold (`app-data-link--linked`), so it no longer outshines the thing that is now the most useful.
// Warnings are never buttons (text lines or boxes), so a gold button is not read as a warning.
import type { CSSProperties } from 'react'

export interface DataLinkButtonProps {
  /** What is added, in the user's words: "folder", "plasmid folder", "reads", "oligo table", "file". The label reads "Add <what>…". */
  what: string
  onClick: () => void
  /** Adding this data is the one next required step of the window: blue instead of gold (#61). */
  next?: boolean
  /** The data link already exists (a folder is chosen, reads are listed): normal button look, gold icon only (#59 over the gold fill). */
  linked?: boolean
  disabled?: boolean
  title?: string
  size?: 'small' | 'normal' | 'large'
  style?: CSSProperties
  /** For a control that must not take the focus from a field on press (a Quick-open dropdown): act on mousedown instead of click. */
  onMouseDownInstead?: boolean
  /** The `data-tour` value of a button a tour step points at (src/tour/tourDefs.ts). */
  dataTour?: string
}

/** The label of a data-link button: always "Add <what>…". */
export const dataLinkLabel = (what: string): string => `Add ${what}…`

/** The class list of a data-link button (exported for the guard test and for a caller that must render its own element). */
export function dataLinkClassName(next = false, size: DataLinkButtonProps['size'] = 'normal', linked = false): string {
  const sz = size === 'small' ? ' bp3-small' : size === 'large' ? ' bp3-large' : ''
  return `bp3-button bp3-icon-folder-new${sz}${next ? ' bp3-intent-primary' : linked ? ' app-data-link--linked' : ' app-data-link'}`
}

export default function DataLinkButton({ what, onClick, next = false, linked = false, disabled, title, size = 'normal', style, onMouseDownInstead, dataTour }: DataLinkButtonProps) {
  return (
    <button
      type="button"
      className={dataLinkClassName(next, size, linked)}
      data-tour={dataTour}
      disabled={disabled}
      title={title}
      style={style}
      onMouseDown={
        onMouseDownInstead
          ? (e) => {
              e.preventDefault()
              onClick()
            }
          : undefined
      }
      onClick={onMouseDownInstead ? undefined : onClick}
    >
      {dataLinkLabel(what)}
    </button>
  )
}
