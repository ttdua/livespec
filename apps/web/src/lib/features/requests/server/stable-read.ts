const TRIES = 3;

async function attempt<T>(
  version: () => Promise<string>,
  read: () => Promise<T>,
  before: string,
  left: number,
): Promise<Readonly<{ contentVersion: string; value: T }>> {
  const value = await read();
  const after = await version();
  if (after === before) return { contentVersion: after, value };
  if (left === 1) throw new Error("the content changed on every read");
  return attempt(version, read, after, left - 1);
}

/** `read`, with the content version it was read at; throws when it moves during three reads. */
export const readStable = async <T>(
  version: () => Promise<string>,
  read: () => Promise<T>,
): Promise<Readonly<{ contentVersion: string; value: T }>> =>
  attempt(version, read, await version(), TRIES);
