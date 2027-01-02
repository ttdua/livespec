import * as v from "valibot";

/** Longest content of one spec item, in characters as JSON, and of one text of a plan, in characters. */
export const MAX_CONTENT_CHARS = 50_000;

export const text = (max: number) => v.pipe(v.string(), v.maxLength(max));
export const line = (min: number, max: number) =>
  v.pipe(v.string(), v.minLength(min), v.maxLength(max), v.regex(/^[^\r\n]*$/, "must be one line"));
export const list = <T extends v.GenericSchema>(item: T, min: number, max: number) =>
  v.pipe(v.array(item), v.minLength(min), v.maxLength(max));
export const int = (min: number) => v.pipe(v.number(), v.integer(), v.minValue(min));

/** One piece of evidence of a finding (Shaping or scout). */
export const evidence = v.variant("kind", [
  v.strictObject({ kind: v.literal("file"), path: text(500), line: int(1) }),
  v.strictObject({ kind: v.literal("command"), command: text(2000), output: text(20000) }),
  v.strictObject({ kind: v.literal("link"), url: text(2000) }),
]);
