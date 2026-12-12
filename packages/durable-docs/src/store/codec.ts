import { isRecord, type DocId } from "@livespec/contracts";
import * as v from "valibot";
import { decodeStoredTagged, decodeVersion, docIdSchema } from "../decode/decode.ts";
import type { DocKind, RequirementBase, StoredTagged, VersionContent } from "../domain/records.ts";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).toSorted()) out[key] = canonical(value[key]);
    return out;
  }
  return value;
}

/** JSON with object keys sorted recursively; arrays keep their order. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonical(value));
}

/** Decodes an op's stored content with its kind; a failure is a defect, naming table and item. */
export function decodeContent(
  table: string,
  itemId: DocId | string,
  kind: DocKind,
  json: string,
): StoredTagged {
  const decoded = decodeStoredTagged(kind, JSON.parse(json));
  if (!decoded.ok) {
    throw new Error(`${table} ${itemId}: stored content is invalid: ${decoded.error.message}`);
  }
  return decoded.value;
}

/** Decodes a version row's content: unlike an op, a stored decision always has its number. */
export function decodeVersionContent(
  itemId: DocId | string,
  kind: DocKind,
  json: string,
): VersionContent {
  const decoded = decodeVersion(kind, JSON.parse(json));
  if (!decoded.ok) {
    throw new Error(`docs_versions ${itemId}: stored content is invalid: ${decoded.error.message}`);
  }
  return decoded.value;
}

const basesSchema = v.array(
  v.object({
    itemId: docIdSchema,
    version: v.pipe(v.number(), v.integer(), v.minValue(1)),
  }),
);

/** Decodes requirement bases; a malformed value is a defect and throws, naming table and item. */
export function decodeBases(
  table: string,
  itemId: DocId | string,
  json: string,
): readonly RequirementBase[] {
  const parsed = v.safeParse(basesSchema, JSON.parse(json));
  if (!parsed.success) {
    throw new Error(`${table} ${itemId}: stored requirement bases are invalid`);
  }
  return parsed.output;
}
