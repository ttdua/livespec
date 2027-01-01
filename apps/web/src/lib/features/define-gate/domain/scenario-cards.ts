import type { Scenario } from "@livespec/durable-docs";
import { diffLines, diffWords, type TextDiff } from "#lib/features/references/domain.ts";
import { scenarioTarget } from "./comment-targets.ts";
import type { ScenarioCard } from "./types.ts";

type Pair = Readonly<{ name: string; before?: Scenario; after?: Scenario }>;

/** Scenarios of one name are matched in their order: the new ones first, then the dropped ones. */
function paired(before: readonly Scenario[], after: readonly Scenario[]): readonly Pair[] {
  const left = [...before];
  const kept = after.map((scenario): Pair => {
    const at = left.findIndex(({ name }) => name === scenario.name);
    const [found] = at === -1 ? [] : left.splice(at, 1);
    const pair = { name: scenario.name, after: scenario };
    return found === undefined ? pair : { ...pair, before: found };
  });
  return [...kept, ...left.map((scenario) => ({ name: scenario.name, before: scenario }))];
}

const asLines = (lines: readonly string[]): string =>
  lines.map((line) => `${line.replaceAll("\n", " ")}\n`).join("");

const linesOf = (text: string): readonly string[] => text.split("\n").slice(0, -1);

const whole = (kind: "same" | "added" | "removed", lines: readonly string[]): TextDiff[] =>
  lines.map((text) => [{ kind, text }]);

/** Lines replacing each other in order are compared by words. */
function replaced(removed: readonly string[], added: readonly string[]): TextDiff[] {
  const shared = Math.min(removed.length, added.length);
  return [
    ...added.slice(0, shared).map((line, at) => diffWords(removed[at] ?? "", line)),
    ...whole("removed", removed.slice(shared)),
    ...whole("added", added.slice(shared)),
  ];
}

/** One difference per line, matching unchanged lines before comparing words. */
function lineDiffs(before: readonly string[], after: readonly string[]): TextDiff[] {
  const diffs: TextDiff[] = [];
  let removed: readonly string[] = [];
  let added: readonly string[] = [];
  for (const { kind, text } of diffLines(asLines(before), asLines(after))) {
    if (kind === "removed") removed = linesOf(text);
    else if (kind === "added") added = linesOf(text);
    else {
      diffs.push(...replaced(removed, added), ...whole("same", linesOf(text)));
      removed = [];
      added = [];
    }
  }
  return [...diffs, ...replaced(removed, added)];
}

const sameLines = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((line, at) => line === b[at]);

function contentOf({
  before,
  after,
}: Pair): Pick<ScenarioCard, "state" | "whenLines" | "thenLines"> {
  if (before === undefined || after === undefined) {
    const only = after ?? before;
    return {
      state: after === undefined ? "removed" : "new",
      whenLines: whole("same", only?.when ?? []),
      thenLines: whole("same", only?.then ?? []),
    };
  }
  const same = sameLines(before.when, after.when) && sameLines(before.then, after.then);
  return {
    state: same ? "same" : "changed",
    whenLines: lineDiffs(before.when, after.when),
    thenLines: lineDiffs(before.then, after.then),
  };
}

/** The scenarios of one requirement as cards, comparing those of the same name. */
export function scenarioCards(
  itemId: string,
  before: readonly Scenario[],
  after: readonly Scenario[],
): readonly ScenarioCard[] {
  const named = new Set<string>();
  return paired(before, after).map((pair, at) => {
    const first = !named.has(pair.name);
    named.add(pair.name);
    return {
      key: `${at}/${pair.name}`,
      name: pair.name,
      ...contentOf(pair),
      ...(first ? { target: scenarioTarget(itemId, pair.name) } : {}),
    };
  });
}
