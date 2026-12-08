import { formatDialogRef, parseDialogRef } from "./dialog-ref.ts";
import type { DialogStack } from "./stack.ts";

const PARAM = "d";

/** Reads the repeated `d` param bottom→top; entries that do not parse are dropped. */
export function stackFromUrl(url: URL): DialogStack {
  return url.searchParams
    .getAll(PARAM)
    .map(parseDialogRef)
    .filter((ref) => ref !== null);
}

/** Returns a copy of `url` whose `d` params are replaced by `stack`; path and other params are kept. */
export function stackToUrl(url: URL, stack: DialogStack): URL {
  const next = new URL(url);
  next.searchParams.delete(PARAM);
  for (const ref of stack) next.searchParams.append(PARAM, formatDialogRef(ref));
  return next;
}
