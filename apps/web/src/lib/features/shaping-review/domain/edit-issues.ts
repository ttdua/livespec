import type { Brief } from "@livespec/shapings";
import { applyProposal, editBrief, type ProposalEdit } from "@livespec/shapings/proposal";

export type ChangeIssues = Readonly<{ name?: string; dependsOn?: string }>;

const COPY = {
  pattern: "Use lower-case letters, digits and single hyphens.",
  repeated: "Another change of this brief has this name.",
  cycle: "These changes depend on each other.",
} as const;

type Issues = ReadonlyMap<string, string>;

const issuesOf = (result: ReturnType<typeof editBrief | typeof applyProposal>): Issues =>
  new Map(result.ok ? [] : result.error.details.issues.map(({ path, message }) => [path, message]));

function nameIssue(message: string | undefined, repeated: boolean): string | undefined {
  if (message?.startsWith("must match") === true) return COPY.pattern;
  if (message?.startsWith("must be at most") === true) return `The name ${message}.`;
  return repeated ? COPY.repeated : undefined;
}

/**
 * What stops an approval, per index of a proposed change; `edits` holds one entry per change.
 * The names and cycles are judged by the rules the server applies.
 */
export function editIssues(
  brief: Brief,
  edits: readonly ProposalEdit[],
): ReadonlyMap<number, ChangeIssues> {
  const named = issuesOf(
    applyProposal(
      brief,
      edits.map((edit) => ({ ...edit, name: edit.base })),
    ),
  );
  const graph = issuesOf(editBrief(brief, edits));
  return new Map(
    edits.flatMap((edit, i) => {
      const repeated = edits.filter((other) => other.base === edit.base).length > 1;
      const name = nameIssue(named.get(`changes.${i}.base`), repeated);
      const cycle = graph.has(`changes.${i}.dependsOn`);
      if (name === undefined && !cycle) return [];
      const issues = {
        ...(name === undefined ? {} : { name }),
        ...(cycle ? { dependsOn: COPY.cycle } : {}),
      };
      return [[i, issues] as const];
    }),
  );
}
