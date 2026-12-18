/** Input limits of the batch commands (the MCP-facing boundary). */
export const MAX_BATCH_ITEMS = 100;
export const MAX_TITLE = 300;
export const MAX_TEXT = 20_000;
export const MAX_PATH = 1_000;

export type Issue = { path: string; message: string };

/** An issue at `path` when `value` is a string longer than `max`. */
export function tooLong(path: string, value: unknown, max: number): Issue[] {
  return typeof value === "string" && value.length > max
    ? [{ path, message: `${path} must be at most ${max} characters` }]
    : [];
}

/** The refusal reason of a path that is too long or unsafe; `undefined` when acceptable. */
export function unsafePath(path: string): string | undefined {
  if (path.length > MAX_PATH) return `path must be at most ${MAX_PATH} characters`;
  if (path.includes("\\")) return "path must not contain a backslash";
  if (path.includes("\0")) return "path must not contain a NUL character";
  if (path.includes("//")) return "path must not contain an empty segment";
  return undefined;
}

/** Whether a batch has more items than one call may carry. */
export const isTooLarge = (items: readonly unknown[]): boolean => items.length > MAX_BATCH_ITEMS;
