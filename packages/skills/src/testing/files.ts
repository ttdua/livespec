import type { SnapshotFile } from "../domain/values.ts";

export function file(path: string, text: string): SnapshotFile {
  return { path, bytes: new TextEncoder().encode(text) };
}

export function skillMd(name: string, description = "Does a thing"): string {
  return `---\nname: ${name}\ndescription: ${description}\n---\n# ${name}\n`;
}
