import * as v from "valibot";

/** Validates an already-decoded column value; a defect throws an Error naming the table and key. */
export function parseStored<S extends v.GenericSchema>(
  schema: S,
  value: unknown,
  owner: string,
): v.InferOutput<S> {
  const result = v.safeParse(schema, value);
  if (result.success) return result.output;
  throw new Error(`corrupt ${owner}: ${result.issues[0].message}`);
}

export const stringList = v.array(v.string());
