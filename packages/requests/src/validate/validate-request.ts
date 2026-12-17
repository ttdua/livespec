import {
  PHASE_KINDS,
  REQUEST_KINDS,
  domainError,
  err,
  idOf,
  parseId,
  type IdKind,
  type Result,
} from "@livespec/contracts";
import { REFERENCE_KINDS } from "@livespec/references";
import * as v from "valibot";
import { type RequestOrigin, type RequestSubject } from "../domain/request.ts";
import { checkNewRequest, type Failure, type NewRequestValid } from "../domain/validate-request.ts";

const text = (message: string) => v.pipe(v.string(message), v.trim(), v.minLength(1, message));
const id = <K extends IdKind>(kind: K) =>
  v.pipe(
    v.string(`must be a ${kind} id`),
    v.check((s) => parseId(kind, s).ok, `must be a valid ${kind} id`),
    v.transform((s) => idOf(kind, s)),
  );

const reference = v.object({
  kind: v.picklist(REFERENCE_KINDS),
  id: text("must be a reference id"),
  version: v.pipe(v.number(), v.integer(), v.minValue(1)),
});

const option = v.object({
  id: text("option id is required"),
  label: text("label is required"),
  consequence: text("consequence is required"),
  recommended: v.optional(v.boolean(), false),
  requiresNotes: v.optional(v.boolean(), false),
});

const subject = v.variant("kind", [
  v.object({ kind: v.literal("change"), changeId: id("change"), unitId: v.optional(id("unit")) }),
  v.object({ kind: v.literal("shaping"), shapingId: id("shaping") }),
]);

const origin = v.object({
  phaseId: v.optional(text("phaseId must not be empty")),
  phaseKind: v.optional(v.picklist(PHASE_KINDS)),
  iteration: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
  unitId: v.optional(id("unit")),
  attempt: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
  sessionId: v.optional(id("session")),
});

const schema = v.object({
  projectId: id("project"),
  kind: v.picklist(REQUEST_KINDS),
  subject,
  origin: v.optional(origin, {}),
  asker: v.optional(id("session")),
  content: v.object({
    ask: v.pipe(text("ask is required"), v.regex(/^[^\r\n]+$/, "ask must be one line")),
    whyNow: text("whyNow is required"),
    evidence: v.optional(v.array(reference), []),
    options: v.optional(v.array(option), []),
    ifNotAnswered: v.object({
      blocking: v.boolean(),
      onLater: text("onLater is required"),
    }),
    briefing: v.optional(
      v.array(
        v.object({ text: text("text is required"), evidence: v.optional(v.array(reference), []) }),
      ),
      [],
    ),
    allowOwnAnswer: v.optional(v.boolean(), false),
  }),
  key: v.optional(text("key must not be empty")),
});

function normalizeSubject(s: v.InferOutput<typeof subject>): RequestSubject {
  if (s.kind === "shaping") return { kind: "shaping", shapingId: s.shapingId };
  return {
    kind: "change",
    changeId: s.changeId,
    ...(s.unitId === undefined ? {} : { unitId: s.unitId }),
  };
}

function normalizeOrigin(o: v.InferOutput<typeof origin>): RequestOrigin {
  return {
    ...(o.phaseId === undefined ? {} : { phaseId: o.phaseId }),
    ...(o.phaseKind === undefined ? {} : { phaseKind: o.phaseKind }),
    ...(o.iteration === undefined ? {} : { iteration: o.iteration }),
    ...(o.unitId === undefined ? {} : { unitId: o.unitId }),
    ...(o.attempt === undefined ? {} : { attempt: o.attempt }),
    ...(o.sessionId === undefined ? {} : { sessionId: o.sessionId }),
  };
}

function schemaFailure(issues: readonly v.BaseIssue<unknown>[]): Failure {
  const paths = issues.map((i) => v.getDotPath(i) ?? "");
  if (paths.some((p) => p === "subject" || p.startsWith("subject."))) {
    return domainError("invalid-subject", "invalid subject", { missing: paths });
  }
  const missing = [...new Set(paths.map((p) => (p === "" ? "request" : p)))];
  return domainError("incomplete-request", "request is incomplete", { missing });
}

export function validateNewRequest(raw: unknown): Result<NewRequestValid, Failure> {
  const parsed = v.safeParse(schema, raw);
  if (!parsed.success) return err(schemaFailure(parsed.issues));
  const { content, kind, key, asker, projectId } = parsed.output;
  return checkNewRequest({
    projectId,
    kind,
    subject: normalizeSubject(parsed.output.subject),
    origin: normalizeOrigin(parsed.output.origin),
    ...(asker === undefined ? {} : { asker }),
    content,
    ...(key === undefined ? {} : { key }),
  });
}
