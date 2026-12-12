import type { SkillCodec, SnapshotFile } from "./values.ts";

const encoder = new TextEncoder();

function u32be(n: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, false);
  return out;
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return a.length - b.length;
}

/** SHA-256 over files sorted by UTF-8 path bytes, each framed as u32be(pathLen) path u32be(byteLen) bytes. */
export function contentHash(files: readonly SnapshotFile[], codec: SkillCodec): string {
  const entries = files
    .map((f) => ({ path: encoder.encode(f.path), bytes: f.bytes }))
    .toSorted((a, b) => compareBytes(a.path, b.path));
  const parts: Uint8Array[] = [];
  for (const e of entries) {
    parts.push(u32be(e.path.length), e.path, u32be(e.bytes.length), e.bytes);
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const all = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return codec.sha256(all);
}
