// The name of an oligo that the chosen list holds (primerNames.ts listNamesByBases): shown as the list has it, not as a field. The file is where such a name is changed, and a name
// typed here would only be remembered next to the list's own, so that the window would show a name the list does not have. One element for both windows that name oligos (#57).
export default function OligoNameFromList({ name, listName }: { name: string; listName: string | undefined }) {
  return (
    <div style={{ fontWeight: 600 }} title={`Name from ${listName ?? 'the chosen table'}, which holds this oligo`}>
      {name}
    </div>
  )
}
