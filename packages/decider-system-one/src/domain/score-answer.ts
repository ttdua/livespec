import type { Result } from "@livespec/contracts";
import { inUnit, invalid, type Answers, type Invalid } from "./answers.ts";
import { recordOrNull } from "./record-or-null.ts";

/** Reads a Score answer by level index; the API's own `score` value is never used. */
function readScore<T extends string>(
  answers: Answers,
  key: string,
  levels: readonly T[],
): Result<{ choice: T; probabilities: Partial<Record<T, number>> }, Invalid> {
  const a = recordOrNull(answers[key]);
  if (a === null || a["type"] !== "score") return invalid(`${key} is not a score`);
  const p = recordOrNull(a["probabilities"]);
  if (p === null) return invalid(`${key} probabilities must be an object`);
  const indices = levels.map((_level, i) => String(i));
  const keys = Object.keys(p);
  if (keys.length !== indices.length || !indices.every((i) => keys.includes(i))) {
    return invalid(`${key} probabilities must name exactly the level indices`);
  }
  const byLevel: Partial<Record<T, number>> = {};
  let best: T | undefined;
  let bestValue = -1;
  for (const [i, level] of levels.entries()) {
    const v = p[String(i)];
    if (!inUnit(v)) return invalid(`${key} probability must be in [0,1]`);
    byLevel[level] = v;
    if (v > bestValue) {
      best = level;
      bestValue = v;
    }
  }
  if (best === undefined) return invalid(`${key} offered no levels`);
  return { ok: true, value: { choice: best, probabilities: byLevel } };
}

/** A question with one offered level is not sent; its answer is that level at probability 1. */
export function readLevels<T extends string>(
  answers: Answers,
  key: string,
  levels: readonly T[],
): Result<{ choice: T; probabilities: Partial<Record<T, number>> }, Invalid> {
  const only = levels[0];
  if (levels.length === 1 && only !== undefined) {
    const probabilities: Partial<Record<T, number>> = {};
    probabilities[only] = 1;
    return { ok: true, value: { choice: only, probabilities } };
  }
  return readScore(answers, key, levels);
}
