import {
  PHASE_KINDS,
  REQUEST_KINDS,
  domainError,
  err,
  idOf,
  ok,
  parseId,
  type DomainError,
  type IdKind,
  type ProjectId,
  type RequestKind,
  type Result,
  type SessionId,
} from "@livespec/contracts";
import { REFERENCE_KINDS } from "@livespec/references";
import * as v from "valibot";
import {
  GATE_PHASE_KIND,
  isGateKind,
  type RequestContent,
  type RequestOption,
  type RequestOrigin,
  type RequestSubject,
} from "./request.ts";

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

/** Input of `open`; validated from `unknown`. */
export type NewRequest = Readonly<{
  projectId: ProjectId;
  kind: RequestKind;
  subject: RequestSubject;
  origin?: RequestOrigin;
  asker?: SessionId;
  content: Omit<RequestContent, "options" | "briefing" | "allowOwnAnswer"> &
    Partial<Pick<RequestContent, "options" | "briefing" | "allowOwnAnswer">>;
  key?: string;
}>;

/** A `NewRequest` after validation: origin and content are complete. */
export type NewRequestValid = Readonly<{
  projectId: ProjectId;
  kind: RequestKind;
  subject: RequestSubject;
  origin: RequestOrigin;
  asker?: SessionId;
  content: RequestContent;
  key?: string;
}>;

type Failure = DomainError<"incomplete-request" | "invalid-subject">;

const GATE_NAMES: Readonly<Partial<Record<RequestKind, string>>> = {
  "shaping-review": "Shaping review",
  "define-gate": "Define gate",
  "plan-gate": "Plan gate",
  "ship-gate": "Ship gate",
};

function gateOptions(kind: RequestKind): readonly RequestOption[] {
  const name = GATE_NAMES[kind] ?? kind;
  return [{ id: "approve", label: "Approve", consequence: `${name} passes`, recommended: false }];
}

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

function subjectProblem(
  kind: RequestKind,
  subj: RequestSubject,
  org: RequestOrigin,
): string | undefined {
  if (kind === "shaping-review") {
    return subj.kind === "shaping" ? undefined : "a shaping review needs a shaping subject";
  }
  if (subj.kind === "shaping") return `${kind} needs a change subject`;
  if (org.phaseId === undefined || org.phaseKind === undefined || org.iteration === undefined) {
    return "a change subject needs origin phaseId, phaseKind and iteration";
  }
  const required = GATE_PHASE_KIND[kind];
  if (required !== undefined && org.phaseKind !== required) {
    return `${kind} needs a ${required} phase, not ${org.phaseKind}`;
  }
  return undefined;
}

function contentMissing(kind: RequestKind, c: RequestContent, supplied: number): string[] {
  const missing: string[] = [];
  const gate = isGateKind(kind);
  const evidenceKinds = c.evidence.filter((r) => r.kind !== "change" && r.kind !== "session");
  if (c.evidence.length === 0 || (gate && evidenceKinds.length === 0)) missing.push("evidence");
  if (!gate && supplied === 0) missing.push("options");
  if (c.allowOwnAnswer && kind !== "question") missing.push("allowOwnAnswer");
  const seen = new Set<string>();
  c.options.forEach((o, i) => {
    if (seen.has(o.id)) missing.push(`options.${i}.id`);
    seen.add(o.id);
  });
  if (c.options.filter((o) => o.recommended).length > 1) missing.push("options.recommended");
  return missing;
}

export function validateNewRequest(raw: unknown): Result<NewRequestValid, Failure> {
  const parsed = v.safeParse(schema, raw);
  if (!parsed.success) return err(schemaFailure(parsed.issues));
  const { content, kind, key, asker, projectId } = parsed.output;
  const org = normalizeOrigin(parsed.output.origin);
  const subj = normalizeSubject(parsed.output.subject);
  const problem = subjectProblem(kind, subj, org);
  if (problem !== undefined) return err(domainError("invalid-subject", problem));
  const supplied = content.options.length;
  const full: RequestContent = {
    ...content,
    options: isGateKind(kind) ? gateOptions(kind) : content.options,
  };
  const missing = contentMissing(kind, full, supplied);
  if (missing.length > 0) {
    return err(domainError("incomplete-request", "request is incomplete", { missing }));
  }
  return ok({
    projectId,
    kind,
    subject: subj,
    origin: org,
    ...(asker === undefined ? {} : { asker }),
    content: full,
    ...(key === undefined ? {} : { key }),
  });
}
