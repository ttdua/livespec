import { file } from "bun";
import process from "node:process";
import * as v from "valibot";

/** One row of the change breakdown: [module, id, scope, dependencies]. */
export const rowsSchema = v.array(
  v.tuple([v.string(), v.string(), v.string(), v.array(v.string())]),
);
export type Row = v.InferOutput<typeof rowsSchema>[number];

/** The progress file shared by the issue scripts. */
export const stateSchema = v.object({
  labels: v.optional(v.array(v.string()), []),
  issues: v.record(v.string(), v.number()),
  subIssues: v.optional(v.array(v.string()), []),
  blocks: v.optional(v.array(v.string()), []),
});
export type State = v.InferOutput<typeof stateSchema>;

/** Reads a JSON file and validates it, failing with the path. */
export async function readJson<const S extends v.GenericSchema>(
  path: string,
  schema: S,
): Promise<v.InferOutput<S>> {
  const raw: unknown = await file(path).json();
  const result = v.safeParse(schema, raw);
  if (!result.success) throw new Error(`${path}: ${v.summarize(result.issues)}`);
  return result.output;
}

/** The breakdown path given as the first CLI argument. */
export function breakdownArg(): string {
  const path = process.argv[2];
  if (path === undefined || path === "") throw new Error("usage: <breakdown.json>");
  return path;
}
