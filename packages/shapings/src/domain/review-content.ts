import type { ChangeId } from "@livespec/contracts";
import type { Amendment, Brief, Finding, ProposedChange } from "./shaping.ts";

/** What the user reads to decide a brief: a one-line question, why now, and the brief's entries. */
export type ReviewContent = Readonly<{
  ask: string;
  whyNow: string;
  briefing: readonly string[];
}>;

type NameOf = (id: ChangeId) => string;

const oneLine = (text: string): string => text.replace(/\s+/g, " ");

const listed = (label: string, items: readonly string[], separator: string): readonly string[] =>
  items.length === 0 ? [] : [`${label}: ${items.join(separator)}`];

const coversLine = (covers: readonly number[]): readonly string[] =>
  listed(
    "Covers",
    covers.map((n) => `#${n}`),
    ", ",
  );

function changeEntry(change: ProposedChange, brief: Brief, nameOf: NameOf): string {
  const dependencies = change.dependsOn.flatMap((d) => {
    const name = "change" in d ? nameOf(d.change) : brief.changes[d.proposed]?.base;
    return name === undefined ? [] : [name];
  });
  return [
    `Change ${change.base} (${change.priority}): ${change.intent}`,
    `Scope: ${change.scope}`,
    `Out of scope: ${change.outOfScope}`,
    ...listed("Affects", change.affected, ", "),
    ...listed("Constraints", change.constraints, "; "),
    ...listed("Open questions", change.openQuestions, "; "),
    ...listed("Depends on", dependencies, ", "),
    ...coversLine(change.covers),
  ].join("\n");
}

const amendmentEntry = (amendment: Amendment, nameOf: NameOf): string =>
  [`Amend ${nameOf(amendment.changeId)}: ${amendment.note}`, ...coversLine(amendment.covers)].join(
    "\n",
  );

function whyNow(round: number, brief: Brief): string {
  if (brief.noChangeReason !== undefined) return `Round ${round}: the brief proposes no change`;
  const count = brief.changes.length;
  const noun = count === 1 ? "change" : "changes";
  return `Round ${round}: the brief proposes ${count} ${noun} and amends ${brief.amendments.length}`;
}

/**
 * The review request text of `brief`. The ask is one line whatever the title holds; the briefing
 * keeps the brief's text as written. A change missing from `changeNames` is shown by its id.
 */
export function reviewContent(input: {
  title: string;
  round: number;
  brief: Brief;
  findings: readonly Finding[];
  changeNames: ReadonlyMap<ChangeId, string>;
}): ReviewContent {
  const { brief, changeNames } = input;
  const title = oneLine(input.title);
  const nameOf: NameOf = (id) => changeNames.get(id) ?? id;
  return {
    ask:
      brief.noChangeReason === undefined
        ? `Approve the brief of Shaping "${title}"?`
        : `Close Shaping "${title}" without a change?`,
    whyNow: whyNow(input.round, brief),
    briefing: [
      ...brief.decisions.map((d) => `Decision: ${d}`),
      ...brief.changes.map((c) => changeEntry(c, brief, nameOf)),
      ...brief.amendments.map((a) => amendmentEntry(a, nameOf)),
      ...(brief.noChangeReason === undefined ? [] : [`No change: ${brief.noChangeReason}`]),
      ...input.findings.map((f) => `Finding (${f.status}): ${f.claim}`),
    ],
  };
}
