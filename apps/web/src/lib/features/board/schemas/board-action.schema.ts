import * as v from "valibot";

/** Same shape `parseId` accepts: 1–200 characters, no whitespace or control characters. */
const id = v.pipe(v.string(), v.regex(/^[^\s\p{Cc}]{1,200}$/u, "Malformed id"));

export const boardActionSchema = v.strictObject({ projectId: id, changeId: id });
