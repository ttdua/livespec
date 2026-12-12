import { isRecord, type DocId } from "@livespec/contracts";
import { decodeStored } from "../domain/decode.ts";
import type { ContentOf, DocKind, RequirementBase, StoredContent } from "../domain/records.ts";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical(value[key]);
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

/** Decodes a version row's content: unlike an op, a stored decision always has its number. */
export function decodeVersionContent(
  itemId: DocId | string,
  kind: DocKind,
  json: string,
): ContentOf<DocKind> {
  const content = decodeContent("docs_versions", itemId, kind, json);
  if (!("status" in content)) return content;
  const { number } = content;
  if (number === undefined) {
    throw new Error(`docs_versions ${itemId}: stored decision has no number`);
  }
  return { ...content, number };
}

function isBase(x: unknown): x is RequirementBase {
  if (!isRecord(x)) return false;
  const { itemId, version } = x;
  return (
    typeof itemId === "string" &&
    itemId.length > 0 &&
    typeof version === "number" &&
    Number.isInteger(version) &&
    version >= 1
  );
}

/** Decodes requirement bases; a malformed value is a defect and throws, naming table and item. */
export function decodeBases(
  table: string,
  itemId: DocId | string,
  json: string,
): readonly RequirementBase[] {
  const raw: unknown = JSON.parse(json);
  if (!Array.isArray(raw) || !raw.every(isBase)) {
    throw new Error(`${table} ${itemId}: stored requirement bases are invalid`);
  }
  return raw;
}
