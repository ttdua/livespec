type Sequenced = Readonly<{ seq: number }>;

/**
 * The loaded rows joined with the newest page, both ascending. The page must overlap the loaded
 * rows, not just touch them, because the last loaded row may have grown since; without an overlap
 * only the page is kept.
 */
export function mergeActivity<T extends Sequenced>(
  loaded: readonly T[],
  newest: readonly T[],
): readonly T[] {
  const first = newest[0];
  const last = loaded.at(-1);
  if (first === undefined) return loaded;
  if (last === undefined || last.seq < first.seq) return newest;
  return [...loaded.filter((r) => r.seq < first.seq), ...newest];
}

/**
 * The loaded rows with an older page before them. A page that does not end right before the first
 * loaded row was read for rows that are gone, and is ignored.
 */
export function prependActivity<T extends Sequenced>(
  loaded: readonly T[],
  older: readonly T[],
): readonly T[] {
  const first = loaded[0];
  const last = older.at(-1);
  if (first === undefined || last === undefined) return loaded;
  return last.seq + 1 === first.seq ? [...older, ...loaded] : loaded;
}
