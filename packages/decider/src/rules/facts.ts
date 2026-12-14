import { MAX_FACT_FILES, type Priority, type WorkFacts } from "@livespec/contracts";
import { assertNever } from "./exhaustive.ts";
import type { Work } from "./work.ts";

const riskyOf = (work: { readonly risky?: boolean }) =>
  work.risky === undefined ? {} : { risky: work.risky };

function kindFacts(work: Work): WorkFacts {
  switch (work.kind) {
    case "implementer":
      return {
        difficulty: work.difficulty,
        files: work.files.slice(0, MAX_FACT_FILES),
        fixRound: work.fixRound,
        ...riskyOf(work),
      };
    case "reviewer":
      return { ...(work.persona === undefined ? {} : { persona: work.persona }), ...riskyOf(work) };
    case "shaping":
    case "main":
    case "scout":
    case "verifier":
      return riskyOf(work);
    default:
      return assertNever(work);
  }
}

export function workFactsOf(work: Work, priority?: Priority): WorkFacts {
  return { ...kindFacts(work), ...(priority === undefined ? {} : { priority }) };
}
