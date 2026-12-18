import * as v from "valibot";
import { KIND_PATTERN, MAX_WATCHED_DIALOGS } from "../domain.ts";

export const dialogRefSchema = v.object({
  kind: v.pipe(v.string(), v.regex(KIND_PATTERN)),
  id: v.pipe(v.string(), v.minLength(1)),
});

export const dialogRefsSchema = v.pipe(v.array(dialogRefSchema), v.maxLength(MAX_WATCHED_DIALOGS));

export const watchArgsSchema = v.object({
  slot: v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
  gen: v.pipe(v.number(), v.integer(), v.minValue(0)),
  refs: dialogRefsSchema,
});
