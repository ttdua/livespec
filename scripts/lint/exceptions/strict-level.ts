import * as v from "valibot";
import { parseConfig, type Project } from "./project.ts";

const strictLevel = v.strictObject({
  lint: v.strictObject({
    plugins: v.array(v.string()),
    jsPlugins: v.array(v.string()),
    categories: v.record(v.string(), v.literal("error")),
    rules: v.record(v.string(), v.unknown()),
  }),
  typecheck: v.record(
    v.string(),
    v.strictObject({
      extends: v.optional(v.string()),
      compilerOptions: v.optional(v.record(v.string(), v.unknown())),
      include: v.optional(v.array(v.string())),
      contentMappers: v.optional(v.unknown()),
    }),
  ),
  clippy: v.record(v.string(), v.unknown()),
});

/** What `lint/strict-level.json` requires of each configuration, at least. */
export type StrictLevel = v.InferOutput<typeof strictLevel>;

/** Reads `lint/strict-level.json`; throws with the schema problem when the file does not match. */
export function readStrictLevel(project: Project): StrictLevel {
  const raw = parseConfig(project, "lint/strict-level.json", (text) => JSON.parse(text));
  const parsed = v.safeParse(strictLevel, raw);
  if (!parsed.success) throw new Error(`lint/strict-level.json: ${v.summarize(parsed.issues)}`);
  return parsed.output;
}
