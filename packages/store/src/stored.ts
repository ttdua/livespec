import * as v from "valibot";
import { parseId, type Id, type IdKind } from "@livespec/contracts";

/** Reads a stored id; an invalid one means the stored data is corrupt. */
export function storedId<K extends IdKind>(kind: K, owner: string, raw: string): Id<K> {
  const parsed = parseId(kind, raw);
  if (!parsed.ok) throw new Error(`corrupt ${owner}: invalid ${kind} id`);
  return parsed.value;
}

/** Parses stored JSON text against a schema; any defect means the stored data is corrupt. */
export function parseStoredJson<S extends v.GenericSchema>(
  schema: S,
  text: string,
  owner: string,
): v.InferOutput<S> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`corrupt ${owner}: invalid JSON`);
  }
  const parsed = v.safeParse(schema, json);
  if (parsed.success) return parsed.output;
  const [issue] = parsed.issues;
  const path = v.getDotPath(issue);
  throw new Error(`corrupt ${owner}: ${path === null ? "" : `${path}: `}${issue.message}`);
}
