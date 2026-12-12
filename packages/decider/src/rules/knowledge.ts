import { assertNever } from "./exhaustive.ts";
import { workProfile } from "./profile.ts";
import type { Work } from "./work.ts";

const SPECIALIST_BONUS = 0.2;

function baseScore(work: Work): number {
  switch (work.kind) {
    case "scout":
    case "verifier":
      return 0.5;
    case "reviewer":
      return 1.3;
    case "shaping":
    case "main":
      return 1.8;
    case "implementer":
      return { low: 0.8, medium: 1.3, high: 1.8 }[work.difficulty];
    default:
      return assertNever(work);
  }
}

/** Knowledge the work needs; ignores risk, effort and attempts. */
export function knowledgeScore(work: Work): number {
  const specialist = workProfile(work).some(
    (need) => need.weight === "core" && (need.tag === "security-review" || need.tag === "data"),
  );
  return Math.round((baseScore(work) + (specialist ? SPECIALIST_BONUS : 0)) * 1000) / 1000;
}
