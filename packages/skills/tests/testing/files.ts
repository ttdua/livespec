import type { SnapshotFile } from "../../src/domain/values.ts";

export function file(path: string, text: string): SnapshotFile {
  return { path, bytes: new TextEncoder().encode(text) };
}

export function skillMd(name: string, description = "Does a thing"): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n# ${name}\n`;
}

/** Test helper: the value, or a failure naming what was missing (replaces `!`). */
export function must<T>(value: T | undefined | null, what = "value"): T {
  if (value === undefined || value === null) throw new Error(`expected ${what} to be present`);
  return value;
}
