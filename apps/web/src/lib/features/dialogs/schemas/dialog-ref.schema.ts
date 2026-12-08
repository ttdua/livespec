import * as v from "valibot";
import { KIND_PATTERN } from "../domain.ts";

export const dialogRefSchema = v.object({
  kind: v.pipe(v.string(), v.regex(KIND_PATTERN)),
  id: v.pipe(v.string(), v.minLength(1)),
});
