import * as v from "valibot";

/** Validates a stored column value; a defect throws an Error naming the table and key. */
export function parseStored<S extends v.GenericSchema>(
  schema: S,
  value: unknown,
  owner: string,
): v.InferOutput<S> {
  const result = v.safeParse(schema, value);
  if (result.success) return result.output;
  const issue = result.issues[0];
  throw new Error(`corrupt ${owner}: ${issue.message}`);
}

/** Parses stored JSON text and validates it; a defect throws an Error naming the table and key. */
export function parseJson<S extends v.GenericSchema>(
  schema: S,
  text: string,
  owner: string,
): v.InferOutput<S> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`corrupt ${owner}: invalid JSON`);
  }
  return parseStored(schema, value, owner);
}

export const stringList = v.array(v.string());
