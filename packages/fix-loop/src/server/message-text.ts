import type { DomainError, FindingId } from "@livespec/contracts";
import type { HaltReason } from "../domain/build.ts";
import type { LoopFinding, LoopVerdict } from "../domain/facts.ts";
import { oneLine, withData } from "./data-text.ts";

export type MainMessage = { readonly class: "signal" | "notice"; readonly text: string };

export type BuildEnd =
  | {
      readonly kind: "green";
      readonly openFindings: readonly LoopFinding[] | "unread";
      readonly stuckRaised: boolean;
    }
  | { readonly kind: "stuck" }
  | {
      readonly kind: "halted";
      readonly reason: HaltReason;
      /** For `dirty-worktree`: the worktree that has uncommitted changes. */
      readonly dirtyWorktree?: string | undefined;
    };

const signal = (text: string): MainMessage => ({ class: "signal", text });

const NOTICE_REASONS: readonly HaltReason[] = [
  "interrupted",
  "phase-left",
  "unit-changed",
  "change-closed",
];

/** The one message about a build that ended or halted; a stop other than a closed session is a notice. */
export function buildEndMessage(i: {
  readonly unitName: string;
  readonly round: number;
  readonly end: BuildEnd;
}): MainMessage {
  const { end, round } = i;
  const unit = `Unit ${oneLine(i.unitName)}`;
  if (end.kind === "stuck") {
    return signal(`${unit} is stuck after round ${round}. A Stuck request was raised.`);
  }
  if (end.kind === "halted") {
    return {
      class: NOTICE_REASONS.includes(end.reason) ? "notice" : "signal",
      text: `${unit} halted in round ${round}: ${end.reason}.${dirtyAdvice(end)}`,
    };
  }
  return greenMessage(`${unit} finished green in round ${round}.`, end);
}

function dirtyAdvice(end: Extract<BuildEnd, { kind: "halted" }>): string {
  if (end.reason !== "dirty-worktree") return "";
  const where = end.dirtyWorktree ?? "A worktree whose path could not be read";
  return ` ${where} has uncommitted changes, which have to be committed or discarded before the next dispatch.`;
}

function greenMessage(summary: string, end: Extract<BuildEnd, { kind: "green" }>): MainMessage {
  const stuck = end.stuckRaised ? " A Stuck request was raised." : "";
  const open = end.openFindings;
  if (open === "unread") return signal(`${summary}${stuck} The open findings could not be read.`);
  if (open.length === 0) return signal(`${summary}${stuck}`);
  const ids = open.map((f) => f.id).join(", ");
  return signal(
    withData(
      `${summary} Open findings still to be closed: ${ids}.${stuck}`,
      "open-findings",
      open.map((f) => `${f.id} (${f.severity}): ${f.title}`).join("\n"),
    ),
  );
}

export type ReviewEnd =
  | {
      readonly kind: "completed";
      readonly round: number;
      readonly findings: number;
      /** The change moved past the reviewed commit. */
      readonly outdated?: true;
    }
  | {
      readonly kind: "verified";
      /** A finding closed before its verdict has none. */
      readonly verdicts: readonly {
        readonly findingId: FindingId;
        readonly verdict?: LoopVerdict;
      }[];
      /** The change moved past the commit of the verifier's dispatch. */
      readonly outdated?: true;
    }
  | {
      readonly kind: "cancelled" | "stopped";
      readonly work: "reviewer" | "verifier";
      readonly round?: number;
      readonly reason: string;
    };

const reviewName = (work: "reviewer" | "verifier", round: number | undefined): string => {
  if (work === "verifier") return "Verification";
  return round === undefined ? "Review" : `Review round ${round}`;
};

const OUTDATED_REVIEW =
  " The change moved on meanwhile, so this result is outdated: review again once its findings are closed.";
const OUTDATED_VERDICTS =
  " The change moved on meanwhile, so these verdicts are outdated: verify again.";

/** The one message about a review or verifier dispatch that ended; a stop is a notice. */
export function reviewEndMessage(end: ReviewEnd): MainMessage {
  if (end.kind === "completed") {
    const noun = end.findings === 1 ? "finding" : "findings";
    const outdated = end.outdated ? OUTDATED_REVIEW : "";
    return signal(
      `Review round ${end.round} is completed with ${end.findings} ${noun}.${outdated}`,
    );
  }
  if (end.kind === "verified") {
    const verdicts = end.verdicts.map(
      (v) => `${v.findingId} ${v.verdict ?? "closed without a verdict"}`,
    );
    const outdated = end.outdated ? OUTDATED_VERDICTS : "";
    return signal(`Verification is done: ${verdicts.join(", ")}.${outdated}`);
  }
  return {
    class: end.kind === "stopped" ? "notice" : "signal",
    text: `${reviewName(end.work, end.round)} was ${end.kind}: ${oneLine(end.reason)}.`,
  };
}

/** The implementer's question as the main agent receives it. */
export function questionMessage(unitName: string, question: string): MainMessage {
  return signal(
    withData(
      `Unit ${oneLine(unitName)} asks a question. Answer it with a note to the unit.`,
      "question",
      question,
    ),
  );
}

/** The reminder to an implementer whose turn ended without a report. */
export function unitReminder(): string {
  return "Your turn ended without a report. Finish the unit and report it with submit_unit_report.";
}

/** The reminder to a reviewer or verifier whose turn ended before its work was done. */
export function reviewReminder(kind: "reviewer" | "verifier"): string {
  return kind === "reviewer"
    ? "Your turn ended before the review was done. Record your findings and complete the review."
    : "Your turn ended before every finding had a verdict. Give the missing verdicts.";
}

/** A refused finish as the implementer receives it; the units message and details are data. */
export function sentBackText(refusal: DomainError<string>): string {
  const details = refusal.details === undefined ? [] : [JSON.stringify(refusal.details, null, 2)];
  return withData(
    `The finish was refused: ${refusal.code}. Fix it, commit, and report again with submit_unit_report.`,
    "refusal",
    [refusal.message, ...details].join("\n"),
  );
}
