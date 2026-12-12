/** Element `i` of a recorded list; fails the test loudly when the expected entry is missing. */
export function nth<T>(items: readonly T[], i: number): T {
  const item = items[i];
  if (item === undefined) throw new Error(`expected an entry at index ${i}, got ${items.length}`);
  return item;
}

/** Narrows an optional fixture value; throws when the fixture is unexpectedly absent. */
export function defined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("expected a defined fixture value");
  return value;
}
