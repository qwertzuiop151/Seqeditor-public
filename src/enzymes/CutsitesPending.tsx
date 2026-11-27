// The one "cut sites are still being computed" mark (issue #150): a spinner, no words (project
// A project rule). Shown where a list or a result needs the background scan of a large construct.
export default function CutsitesPending() {
  return (
    <div className="bp3-spinner bp3-small" style={{ padding: 16 }} role="progressbar" aria-label="Computing cut sites">
      <div className="bp3-spinner-animation">
        <svg width="20" height="20" strokeWidth="16" viewBox="0 0 100 100">
          <path className="bp3-spinner-track" d="M 50,50 m 0,-45 a 45,45 0 1 1 0,90 a 45,45 0 1 1 0,-90" />
          <path className="bp3-spinner-head" d="M 50,50 m 0,-45 a 45,45 0 1 1 0,90 a 45,45 0 1 1 0,-90" pathLength="280" strokeDasharray="280 280" strokeDashoffset="210" />
        </svg>
      </div>
    </div>
  )
}
