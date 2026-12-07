import { sameModel, type ModelRef } from "@livespec/contracts";
const LEAF_KEYS: ReadonlySet<string> = new Set(["orchestratorModel"]);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isModel = (v: unknown): v is ModelRef =>
  isRecord(v) && typeof v.agentId === "string" && typeof v.modelId === "string";

const sameLeaf = (a: unknown, b: unknown): boolean =>
  isModel(a) && isModel(b) ? sameModel(a, b) : JSON.stringify(a) === JSON.stringify(b);

function collect(before: unknown, after: unknown, prefix: string, out: string[]): void {
  const a = isRecord(before) ? before : {};
  const b = isRecord(after) ? after : {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const path = prefix === "" ? key : `${prefix}.${key}`;
    const x = a[key];
    const y = b[key];
    if (!LEAF_KEYS.has(key) && isRecord(x) && isRecord(y)) collect(x, y, path, out);
    else if (!sameLeaf(x, y)) out.push(path);
  }
}

/** Sorted dotted paths of the leaf values that differ between two settings objects. */
export function changedPaths(before: object, after: object): string[] {
  const out: string[] = [];
  collect(before, after, "", out);
  return out.sort();
}
