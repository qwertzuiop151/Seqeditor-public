// OVE stores annotation buckets (features / primers / parts) in two shapes depending on
// the lifecycle: a PLAIN ARRAY straight out of a parser (pre-updateEditor), or an
// ID-KEYED OBJECT ({ id: item }) once OVE has tidied it into editor state. Three call
// sites (map normalizer, appearance stamper, GenBank exporter) each re-inlined the same
// coercion; this is the one shared version.

/** Coerce an OVE id-keyed object OR a plain array (OR null/other) to an array. */
export function asOveArray<T>(coll: unknown): T[] {
  if (Array.isArray(coll)) return coll as T[]
  if (coll && typeof coll === 'object') return Object.values(coll as Record<string, T>)
  return []
}
