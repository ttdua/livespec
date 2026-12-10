import type { PackSkill } from "@livespec/skills";
import type { PackManifest } from "./manifest.ts";

const encoder = new TextEncoder();

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeys((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

function framed(bytes: Uint8Array): Uint8Array[] {
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, bytes.length, false);
  return [len, bytes];
}

function byPath(a: { path: string }, b: { path: string }): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/**
 * Hash of what a pack version contains: manifest (stable key order) and skills (order significant,
 * files by path). The source revision is deliberately excluded.
 */
export function contentHash(
  manifest: PackManifest,
  skills: readonly PackSkill[],
  sha256: (bytes: Uint8Array) => string,
): string {
  const parts: Uint8Array[] = [];
  const text = (s: string) => parts.push(...framed(encoder.encode(s)));
  text(JSON.stringify(sortKeys(manifest)));
  for (const skill of skills) {
    text(skill.name);
    text(skill.description);
    for (const file of [...skill.files].sort(byPath)) {
      text(file.path);
      parts.push(...framed(file.bytes));
    }
    text("\u0000end-skill");
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return sha256(all);
}
