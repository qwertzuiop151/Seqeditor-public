// Ambient global augmentations for the SeqEditor app.
//
// OVE installs `window.toastr` (a toastr-compatible object) and fires import/
// export success/error toasts through it. We read it optionally in the chrome
// affordances, so declare its shape here to keep `tsc -b` green without pulling
// in the full toastr typings.

interface ToastrLike {
  success(message: string, title?: string): void
  error(message: string, title?: string): void
  warning(message: string, title?: string): void
  info(message: string, title?: string): void
}

interface Window {
  toastr?: ToastrLike
  /** OVE's "Clear all toasts" handle — see util/toastClearAll.ts for why we override it (issue #48). */
  __tgClearAllToasts?: () => void
}
