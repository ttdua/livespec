import { err, idOf, ok, type ChangeId, type ProjectId, type Result } from "@livespec/contracts";
import type { ChangeFact } from "./change-fact.ts";
import type { ItemRefusal } from "./errors.ts";
import type { Disposition, Finding } from "./finding.ts";
import { MAX_TEXT, tooLong, type Issue } from "./limits.ts";
import { isRecord, text as rawText, type Raw } from "./raw.ts";

export type DispositionFacts = {
  /** Timestamp the caller stamps on the disposition. */
  at: string;
  targetChange?: ChangeFact;
  originProjectId: ProjectId;
  originChangeId: ChangeId;
  commitVerified?: boolean;
  refVersion?: number;
  answeredUnrecorded: boolean;
};

type Code = ItemRefusal["code"];

/** A well-formed agent item: shape checked, links and evidence not yet verified. */
type Parsed =
  | { kind: "fixed"; commit?: string; ref?: string; version?: number }
  | { kind: "rejected"; reason: string; verification?: string }
  | { kind: "moved-to-change"; reason: string; changeId: ChangeId };

const text = rawText;

function parseFixed(item: Raw): Parsed | undefined {
  const evidence = item["evidence"];
  if (!isRecord(evidence)) return undefined;
  const version = typeof evidence["version"] === "number" ? evidence["version"] : undefined;
  const commit = text(evidence["commit"]);
  const ref = text(evidence["ref"]);
  return {
    kind: "fixed",
    ...(commit === undefined ? {} : { commit }),
    ...(ref === undefined ? {} : { ref }),
    ...(version === undefined ? {} : { version }),
  };
}

/** The field issues of a disposition item: a reason over the limit. */
export function dispositionIssues(item: unknown): Issue[] {
  return isRecord(item) ? tooLong("reason", item["reason"], MAX_TEXT) : [];
}

function parseItem(item: unknown): Parsed | undefined {
  if (!isRecord(item) || dispositionIssues(item).length > 0) return undefined;
  const reason = text(item["reason"]);
  if (item["kind"] === "fixed") return parseFixed(item);
  if (item["kind"] === "rejected" && reason !== undefined) {
    const verification = text(item["verification"]);
    return { kind: "rejected", reason, ...(verification === undefined ? {} : { verification }) };
  }
  const changeId = text(item["changeId"]);
  if (item["kind"] === "moved-to-change" && reason !== undefined && changeId !== undefined) {
    return { kind: "moved-to-change", reason, changeId: idOf("change", changeId) };
  }
  return undefined;
}

const isUserOnly = (item: unknown): boolean =>
  isRecord(item) && (item["kind"] === "new-change" || item["kind"] === "needs-shaping");

const isPending = (f: Finding): boolean => f.decisions.some((d) => d.state === "pending");

function guardLink(changeId: ChangeId, facts: DispositionFacts): Code | undefined {
  if (changeId === facts.originChangeId) return "invalid-target";
  const target = facts.targetChange;
  if (target !== undefined && target.projectId !== facts.originProjectId) return "invalid-target";
  if (target === undefined || target.stage === "closed") return "target-not-open";
  return undefined;
}

type Fixed = Extract<Parsed, { kind: "fixed" }>;

function fixedProof(
  finding: Finding,
  p: Fixed,
  facts: DispositionFacts,
): Result<{ commit: string } | { ref: string; version: number }, Code> {
  const loc = finding.location;
  if (loc.kind === "file") {
    if (p.commit === undefined) return err("invalid-disposition");
    return facts.commitVerified === true ? ok({ commit: p.commit }) : err("fix-not-verified");
  }
  if (p.ref !== loc.ref || p.version === undefined) return err("invalid-disposition");
  const current = facts.refVersion;
  const later = p.version > (loc.version ?? 0) && current !== undefined && p.version <= current;
  return later ? ok({ ref: p.ref, version: p.version }) : err("fix-not-verified");
}

function buildFixed(finding: Finding, p: Fixed, facts: DispositionFacts) {
  const proof = fixedProof(finding, p, facts);
  if (!proof.ok) return proof;
  const base = { reason: "", by: "agent" as const, at: facts.at };
  return ok<Disposition>({ ...base, kind: "fixed", evidence: proof.value });
}

function build(finding: Finding, p: Parsed, facts: DispositionFacts): Result<Disposition, Code> {
  const base = { by: "agent" as const, at: facts.at };
  if (p.kind === "fixed") return buildFixed(finding, p, facts);
  if (p.kind === "rejected") {
    const verification = p.verification === undefined ? {} : { verification: p.verification };
    return ok({ ...base, kind: "rejected", reason: p.reason, ...verification });
  }
  const refusal = guardLink(p.changeId, facts);
  if (refusal !== undefined) return err(refusal);
  return ok({ ...base, kind: "moved-to-change", reason: p.reason, changeId: p.changeId });
}

function precheck(finding: Finding | undefined, item: unknown): Code | undefined {
  if (finding === undefined) return "finding-not-found";
  if (finding.disposition !== undefined) return "finding-closed";
  if (isUserOnly(item)) return "user-decision-required";
  return undefined;
}

function pendingRefusal(finding: Finding, p: Parsed, facts: DispositionFacts): Code | undefined {
  if (p.kind === "fixed") return undefined;
  return isPending(finding) || facts.answeredUnrecorded ? "decision-pending" : undefined;
}

/** Decides one `closeFindings` item; refusals follow the spec order. */
export function decideDisposition(
  finding: Finding | undefined,
  item: unknown,
  facts: DispositionFacts,
): Result<Disposition, Code> {
  const early = precheck(finding, item);
  if (early !== undefined || finding === undefined) return err(early ?? "finding-not-found");
  const parsed = parseItem(item);
  if (parsed === undefined) return err("invalid-disposition");
  const waiting = pendingRefusal(finding, parsed, facts);
  if (waiting !== undefined) return err(waiting);
  return build(finding, parsed, facts);
}
