import type { ReviewerPersona } from "@livespec/decider";
import {
  renderTaskPacket,
  type DataBlock,
  type PhaseContext,
  type TaskPacketRequest,
} from "@livespec/prompts";
import type { Attempt } from "../domain/attempt.ts";
import { isEscalated } from "../domain/choose-session.ts";
import type { LoopFinding, LoopUnit } from "../domain/facts.ts";
import { isBuiltForContract, latestFailure } from "../domain/finish-result.ts";
import type { ReviewRange } from "../domain/review-range.ts";
import { findingDetail, findingHead, findingText, oneLine } from "./data-text.ts";

type Fact = TaskPacketRequest["facts"][number];

const fact = (label: string, value: string): Fact => ({ label, value: oneLine(value) });

const block = (source: string, content: string): DataBlock => ({ source, content });

function packet(phase: PhaseContext | undefined, request: TaskPacketRequest): string {
  const rendered = renderTaskPacket({ ...request, ...(phase ? { phase } : {}) });
  if (rendered.ok) return rendered.value;
  const paths = rendered.error.details.issues.map((i) => i.path).join(", ");
  throw new Error(`invalid task packet: ${paths}`);
}

export type ImplementerTask = {
  readonly phase?: PhaseContext;
  readonly changeName: string;
  readonly unit: LoopUnit;
  readonly round: number;
  /** The unit's open findings. */
  readonly findings: readonly LoopFinding[];
  /** Whether an open finding keeps the unit from done, whether or not it is to be fixed. */
  readonly keepsOpen: boolean;
  /**
   * The attempts before the one being started, oldest first; given to a new session of a later
   * round or of a restarted budget.
   */
  readonly history?: readonly Attempt[];
};

function requirementsText(unit: LoopUnit): string {
  return unit.requirements
    .map((r) =>
      [
        `Requirement: ${r.name}`,
        r.text,
        ...r.scenarios.flatMap((s) => [`Scenario: ${s.name}`, s.text]),
      ].join("\n"),
    )
    .join("\n\n");
}

/** Outcome of the finish of the attempt's round within the attempt's own budget. */
function outcomeOf(a: Attempt, unit: LoopUnit, history: readonly Attempt[]): string {
  const laterBudgets = [unit.budgetFrom, ...history.map((h) => h.budgetFrom)].filter(
    (from) => from > a.budgetFrom,
  );
  const end = Math.min(...laterBudgets);
  const finish = unit.receipts.find(
    (r) => r.kind === "finish" && r.round === a.round && r.seq > a.budgetFrom && r.seq <= end,
  );
  return finish?.outcome ?? "not finished";
}

function attemptText(a: Attempt, outcome: string): string {
  const head = `Round ${a.round}, outcome: ${outcome}`;
  if (a.report === undefined) return `${head}\nNo report.`;
  const list = (title: string, items: readonly string[]) =>
    items.length === 0 ? [] : [title, ...items.map((item) => `- ${item}`)];
  return [
    head,
    `Notes: ${a.report.notes}`,
    ...list("Discoveries:", a.report.discoveries),
    ...list("Tests run:", a.report.testsRun),
  ].join("\n");
}

function implementerFacts(i: ImplementerTask, conflicted: boolean): Fact[] {
  const { unit, round, history = [] } = i;
  const facts = [
    fact("Change", i.changeName),
    fact("Unit", unit.name),
    fact("Commit trailer", `Livespec-Unit: ${i.changeName}/${unit.name}`),
    fact("Round", `${round} of ${unit.budget}`),
  ];
  if (isEscalated(round) && history.length > 0) {
    const times = new Set(history.map((a) => `${a.budgetFrom}/${a.round}`)).size;
    facts.push(
      fact(
        "Earlier attempts",
        `The unit was attempted ${times} times. Earlier implementers tried this. You now own this unit.`,
      ),
    );
  }
  if (conflicted) {
    facts.push(
      fact(
        "Merge conflict",
        "Merge the change branch into the unit worktree, resolve the conflicting paths and commit.",
      ),
    );
  }
  if (i.findings.length > 0) {
    facts.push(
      fact("Open findings", "Fix them. Verify may already pass while a finding is still open."),
    );
  }
  if (!i.keepsOpen && isBuiltForContract(unit)) {
    facts.push(
      fact(
        "Nothing left to fix",
        "No finding of this unit is open any more. If no change is needed, report without a new commit.",
      ),
    );
  }
  return facts;
}

/** The parts of an implementer's task packet, as they can be cut to bound its length. */
export type TaskContent = {
  readonly phase?: PhaseContext;
  readonly facts: readonly Fact[];
  readonly requirements?: string | undefined;
  readonly files?: string | undefined;
  readonly verify?: string | undefined;
  readonly failure?: string | undefined;
  /** `head` names the finding; `detail` is empty once nothing of its text is left. */
  readonly findings: readonly { readonly head: string; readonly detail: string }[];
  /** Oldest first. */
  readonly attempts: readonly { readonly round: number; readonly text: string }[];
  /** What was cut, stated in the `Left out` fact. */
  readonly leftOut: readonly string[];
};

/** The uncut content of one round of a unit. */
export function taskContent(i: ImplementerTask): TaskContent {
  const { unit, history = [] } = i;
  const failure = i.round >= 2 ? latestFailure(unit) : undefined;
  return {
    ...(i.phase ? { phase: i.phase } : {}),
    facts: implementerFacts(i, failure?.kind === "conflict"),
    requirements: requirementsText(unit),
    ...(unit.files.length === 0 ? {} : { files: unit.files.join("\n") }),
    verify: unit.verify,
    ...(failure === undefined
      ? {}
      : {
          failure:
            failure.kind === "output"
              ? failure.text
              : `Conflicting paths:\n${failure.paths.join("\n")}`,
        }),
    findings: i.findings.map((f) => ({ head: findingHead(f), detail: findingDetail(f) })),
    attempts: history.map((a) => ({
      round: a.round,
      text: attemptText(a, outcomeOf(a, unit, history)),
    })),
    leftOut: [],
  };
}

const optionalBlock = (source: string, content: string | undefined): DataBlock[] =>
  content === undefined ? [] : [block(source, content)];

/** The task packet holding `content`. */
export function renderImplementerTask(content: TaskContent): string {
  const data = [
    ...optionalBlock("requirements", content.requirements),
    ...optionalBlock("files", content.files),
    ...optionalBlock("verify-command", content.verify),
    ...optionalBlock("latest-failure", content.failure),
    ...content.findings.map((f) =>
      block("open-finding", f.detail === "" ? f.head : `${f.head}\n${f.detail}`),
    ),
    ...content.attempts.map((a) => block("earlier-attempt", a.text)),
  ];
  const leftOut =
    content.leftOut.length === 0 ? [] : [fact("Left out", content.leftOut.join("; "))];
  return packet(content.phase, {
    goal: "Build the unit in this worktree until its Verify command passes.",
    facts: [...content.facts, ...leftOut],
    doneWhen:
      "Verify passes, every commit carries the commit trailer, the worktree is clean and submit_unit_report was accepted.",
    data,
  });
}

export type ReviewerTask = {
  readonly phase?: PhaseContext;
  readonly changeName: string;
  /** Absent for a review of the whole change. */
  readonly unitName?: string;
  readonly persona?: ReviewerPersona;
  /** The commit the round reviews. */
  readonly commit: string;
  readonly range: ReviewRange;
};

/** The task packet of a review round; the findings of `range.previous` make it a re-review. */
export function reviewerTask(i: ReviewerTask): string {
  const { range } = i;
  return packet(i.phase, {
    goal: "Review the diff range and record each defect as a finding with evidence.",
    facts: [
      fact("Change", i.changeName),
      fact("Subject", i.unitName === undefined ? "the whole change" : `unit ${i.unitName}`),
      fact("Persona", i.persona ?? "whole-change"),
      fact("Reviewed commit", i.commit),
      fact("Diff range", `${range.from}..${range.to}`),
      fact(
        "Checkout",
        "You work in the change's worktree. It is locked and may move past the reviewed commit, so read the range with git (`git diff`, `git show`).",
      ),
      ...(range.previous === undefined
        ? []
        : [
            fact(
              "Re-review",
              "Check each fix of the earlier findings and report new defects only inside the diff range.",
            ),
          ]),
    ],
    doneWhen: "Every finding is recorded and the review is completed.",
    data: (range.previous?.findings ?? []).map((f) => block("earlier-finding", findingText(f))),
  });
}

/** The task packet of a verifier. */
export function verifierTask(i: {
  readonly phase?: PhaseContext;
  readonly changeName: string;
  readonly findings: readonly LoopFinding[];
}): string {
  return packet(i.phase, {
    goal: "Confirm or refute each finding with evidence, or mark it unclear when it could not be checked.",
    facts: [fact("Change", i.changeName), fact("Findings", `${i.findings.length}`)],
    doneWhen: "Every finding has a verdict.",
    data: i.findings.map((f) => block("finding", findingText(f))),
  });
}
