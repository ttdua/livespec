import * as v from "valibot";

/** Same shape `parseId` accepts: 1–200 characters, no whitespace or control characters. */
const id = v.pipe(v.string(), v.regex(/^[^\s\p{Cc}]{1,200}$/u, "Malformed id"));
const kind = v.picklist(["change", "shaping"]);
const seq = v.pipe(v.number(), v.integer(), v.minValue(1));

const MAX_CURSOR = 200;

export const timelineRefSchema = v.strictObject({ kind, id });

export const sessionIdSchema = id;

export const activityArgSchema = v.strictObject({ sessionId: id, before: v.exactOptional(seq) });

export const activityDetailArgSchema = v.strictObject({ sessionId: id, seq });

export const threadArgSchema = v.strictObject({
  shapingId: id,
  cursor: v.exactOptional(v.pipe(v.string(), v.minLength(1), v.maxLength(MAX_CURSOR))),
});

/** The ids come from a URL: a malformed one names no item, which is a 404 and no bad request. */
export const itemPageArgSchema = v.strictObject({ projectId: v.string(), kind, id: v.string() });

export const timelineActionSchema = v.strictObject({
  kind,
  id,
  action: v.picklist(["pause", "resume", "interrupt", "new-session"]),
});

export const stopSessionSchema = v.strictObject({ sessionId: id });
