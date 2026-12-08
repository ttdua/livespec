import { isDeepStrictEqual } from "node:util";
import * as v from "valibot";
import { KIND_PATTERN } from "../domain.ts";

export const MAX_DRAFT_BYTES = 65536;
export const MAX_DRAFT_KEY_LENGTH = 256;

// Built from KIND_PATTERN's source so the kind rule has one definition.
const KEY_PATTERN = new RegExp(`^${KIND_PATTERN.source.slice(1, -1)}:.+$`, "s");

/** True when `value` survives a JSON round trip unchanged and fits the size limit. */
function isJsonValue(value: unknown): boolean {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    return false;
  }
  if (typeof text !== "string") return false;
  if (new TextEncoder().encode(text).length > MAX_DRAFT_BYTES) return false;
  return isDeepStrictEqual(JSON.parse(text), value);
}

export const draftKeySchema = v.pipe(
  v.string(),
  v.maxLength(MAX_DRAFT_KEY_LENGTH, "Draft key too long"),
  v.regex(KEY_PATTERN, "Malformed draft key"),
);

export const saveDraftSchema = v.object({
  key: draftKeySchema,
  value: v.pipe(v.unknown(), v.check(isJsonValue, "Draft value must be JSON of at most 64 KiB")),
});

/** True when `input` is a valid `saveDraft` argument. */
export const isSaveDraft = (input: unknown): boolean => v.is(saveDraftSchema, input);
