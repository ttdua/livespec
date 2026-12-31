import type { ChangeId } from "@livespec/contracts";
import type { Brief, ProposedChange } from "@livespec/shapings";
import { proposedTarget, type ProposalEdit } from "@livespec/shapings/proposal";
import { dependencyKey, offeredDependencies, type Dependency } from "./proposal-edits.ts";

export type DependencyOption = Readonly<{
  key: string;
  dependency: Dependency;
  label: string;
  checked: boolean;
}>;

/** One proposed change as shown. */
export type ChangeCard = Readonly<{
  key: string;
  index: number;
  /** The final name, or the one entered while that is not known. */
  title: string;
  /** Why the final name differs from the one entered. */
  taken?: string;
  /** Comment target and label, both of the base name in the submitted brief. */
  target: string;
  label: string;
  /** The written fields that cannot be edited. */
  sections: readonly Readonly<{ heading: string; lines: readonly string[] }>[];
  edit: ProposalEdit;
  options: readonly DependencyOption[];
  /** The names of the changes it depends on. */
  dependsOn: readonly string[];
}>;

type Shown = Readonly<{
  brief: Brief;
  edits: readonly ProposalEdit[];
  /** The final names in brief order, when known. */
  names: readonly string[] | undefined;
  closed: boolean;
  changeNames: Readonly<Record<string, string>>;
}>;

export const changeNameIn =
  (changeNames: Shown["changeNames"]) =>
  (id: ChangeId): string =>
    changeNames[id] ?? "a change";

/** The name of proposed change `index`, its title: final, else entered, else as submitted. */
export const proposedNameIn =
  ({ brief, edits, names }: Pick<Shown, "brief" | "edits" | "names">) =>
  (index: number): string => {
    const entered = edits[index]?.base ?? "";
    return names?.[index] ?? (entered === "" ? (brief.changes[index]?.base ?? "") : entered);
  };

const sectionsOf = (change: ProposedChange): ChangeCard["sections"] =>
  [
    { heading: "Intent", lines: [change.intent] },
    { heading: "Scope", lines: [change.scope] },
    { heading: "Out of scope", lines: [change.outOfScope] },
    { heading: "Constraints", lines: change.constraints },
    { heading: "Open questions", lines: change.openQuestions },
    { heading: "Affects", lines: change.affected },
    { heading: "Covers", lines: change.covers.map((issue) => `#${issue}`) },
  ].filter(({ lines }) => lines.length > 0);

export function changeCards(shown: Shown): readonly ChangeCard[] {
  const { brief, edits, names, closed, changeNames } = shown;
  const changeName = changeNameIn(changeNames);
  const proposedName = proposedNameIn(shown);
  const nameOf = (d: Dependency): string =>
    "change" in d ? changeName(d.change) : proposedName(d.proposed);
  return brief.changes.map((change, index) => {
    const edit = edits[index] ?? change;
    const name = names?.[index];
    const taken =
      closed || name === undefined || name === edit.base
        ? undefined
        : `Will be named ${name}, because ${edit.base} is taken.`;
    const chosen = new Set(edit.dependsOn.map(dependencyKey));
    return {
      key: change.base,
      index,
      title: proposedName(index),
      ...(taken === undefined ? {} : { taken }),
      target: proposedTarget(change.base),
      label: change.base,
      sections: sectionsOf(change),
      edit,
      options: offeredDependencies(brief, index).map((dependency) => ({
        key: dependencyKey(dependency),
        dependency,
        label: nameOf(dependency),
        checked: chosen.has(dependencyKey(dependency)),
      })),
      dependsOn: edit.dependsOn.map(nameOf),
    };
  });
}
