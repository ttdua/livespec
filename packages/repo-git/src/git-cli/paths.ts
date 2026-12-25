import { realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

/** `realpath` of the nearest existing ancestor plus the remaining segments. */
export async function canonicalPath(path: string): Promise<string> {
  const absolute = resolve(path);
  const tail: string[] = [];
  let current = absolute;
  for (;;) {
    try {
      return join(await realpath(current), ...tail);
    } catch {
      const parent = dirname(current);
      if (parent === current) return absolute;
      tail.unshift(basename(current));
      current = parent;
    }
  }
}
