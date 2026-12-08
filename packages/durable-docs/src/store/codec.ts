import type { DocId } from "@livespec/contracts";
import { decodeStored } from "../domain/decode.ts";
import type { DocKind, RequirementBase, StoredContent } from "../domain/records.ts";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = canonical((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/** JSON with object keys sorted recursively; arrays keep their order. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonical(value));
}

/** Decodes stored content; a failure is a defect and throws, naming table and item. */
export function decodeContent(
  table: string,
  itemId: DocId | string,
  kind: DocKind,
  json: string,
): StoredContent<DocKind> {
  const decoded = decodeStored(kind, JSON.parse(json));
  if (!decoded.ok) {
    throw new Error(`${table} ${itemId}: stored content is invalid: ${decoded.error.message}`);
  }
  return decoded.value;
}

export function decodeBases(json: string): readonly RequirementBase[] {
  return JSON.parse(json) as readonly RequirementBase[];
}
