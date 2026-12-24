import {
  domainError,
  err,
  ok,
  type DomainError,
  type ProjectId,
  type RequestKind,
  type Result,
  type SessionId,
} from "@livespec/contracts";
import {
  GATE_PHASE_KIND,
  isGateKind,
  type RequestContent,
  type RequestOption,
  type RequestOrigin,
  type RequestSubject,
} from "./request.ts";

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

export type Failure = DomainError<"incomplete-request" | "invalid-subject">;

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

function subjectProblem(
  kind: RequestKind,
  subj: RequestSubject,
  org: RequestOrigin,
): string | undefined {
  if (kind === "shaping-review") {
    return subj.kind === "shaping" ? undefined : "a shaping review needs a shaping subject";
  }
  if (kind === "question" && subj.kind === "shaping") return undefined;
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

/** Reserved for an own answer; no real option may use it. */
const OWN_OPTION_ID = "own";

/** A Shaping review cites exactly its Shaping; a gate cites more than its change and session. */
function evidenceMissing(kind: RequestKind, subject: RequestSubject, c: RequestContent): boolean {
  if (kind === "shaping-review") {
    const [only, ...others] = c.evidence;
    const citesSubject =
      only?.kind === "shaping" && subject.kind === "shaping" && only.id === subject.shapingId;
    return !citesSubject || others.length > 0;
  }
  if (!isGateKind(kind)) return c.evidence.length === 0;
  return c.evidence.every((r) => r.kind === "change" || r.kind === "session");
}

function contentMissing(
  kind: RequestKind,
  subject: RequestSubject,
  c: RequestContent,
  supplied: number,
): string[] {
  const missing: string[] = [];
  const gate = isGateKind(kind);
  if (evidenceMissing(kind, subject, c)) missing.push("evidence");
  if (!gate && supplied === 0) missing.push("options");
  if (c.allowOwnAnswer && kind !== "question") missing.push("allowOwnAnswer");
  const seen = new Set<string>();
  c.options.forEach((o, i) => {
    if (seen.has(o.id) || o.id === OWN_OPTION_ID) missing.push(`options.${i}.id`);
    seen.add(o.id);
  });
  if (c.options.filter((o) => o.recommended).length > 1) missing.push("options.recommended");
  return missing;
}

/** Pure checks on a parsed request: subject and phase rules, gate options, required context. */
export function checkNewRequest(input: NewRequestValid): Result<NewRequestValid, Failure> {
  const { kind, subject, origin } = input;
  const problem = subjectProblem(kind, subject, origin);
  if (problem !== undefined) return err(domainError("invalid-subject", problem));
  const supplied = input.content.options.length;
  const content: RequestContent = {
    ...input.content,
    options: isGateKind(kind) ? gateOptions(kind) : input.content.options,
  };
  const missing = contentMissing(kind, subject, content, supplied);
  if (missing.length > 0) {
    return err(domainError("incomplete-request", "request is incomplete", { missing }));
  }
  return ok({ ...input, content });
}
