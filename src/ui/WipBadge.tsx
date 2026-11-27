// The mark of a module that is released but not finished. 29.10.2026: there is ONE version, and Custom cloning and Golden Gate
// assembly are in it, marked "work in progress". One component, so the Tools menu, the start screen and the windows say it the same way.
// Which modules carry it is decided in the module catalogue (`wip: true` in moduleCatalog.ts), and the badge asks the catalogue itself:
// a window or a menu row gives the id of its module and never decides whether the mark is shown.
import { moduleInfoOf } from '../workspace/moduleCatalog'

export const WIP_TEXT = 'Work in progress'

/** The mark for the module with this catalogue id ('tool:golden-gate'): shown where the catalogue says `wip`, nothing for any other module. */
export default function WipBadge({ module }: { module: string }) {
  return moduleInfoOf(module)?.wip ? <span className="wip-badge">{WIP_TEXT}</span> : null
}
