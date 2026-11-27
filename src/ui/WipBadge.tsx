// The mark of a module that is released but not finished. 29.10.2026: there is ONE version, and Custom cloning and Golden Gate
// assembly are in it, marked "work in progress". One component, so the Tools menu, the start screen and the windows say it the same way.
// Which modules carry it is decided in the module catalogue (`wip: true` in moduleCatalog.ts), nowhere else.
export const WIP_TEXT = 'Work in progress'

export default function WipBadge() {
  return <span className="wip-badge">{WIP_TEXT}</span>
}
