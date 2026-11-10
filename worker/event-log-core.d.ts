export function peopleForEntry(
  entry: { participants?: string[]; summary?: string; sources?: { author?: string }[] },
  people: ReadonlyArray<{ id?: string; vtuber: string; character?: string | null; avatar?: string | null; x?: string | null }>,
): Array<{ id?: string; vtuber: string; character: string | null; avatar: string | null; x?: string | null }>
