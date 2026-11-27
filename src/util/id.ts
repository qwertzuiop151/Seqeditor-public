// Shared opaque-id source. Two modules previously rolled their own session-unique id
// generator (designModel's box counter, primerActions' Date.now-based uid). A plain
// monotonic counter is enough (ids are ephemeral keys, never persisted identity) and stays
// deterministic — better for tests than Date.now().

/** A factory of `${prefix}-${n}` ids, unique within the session, starting at 1. */
export function makeIdFactory(prefix: string): () => string {
  let n = 0
  return () => `${prefix}-${++n}`
}
