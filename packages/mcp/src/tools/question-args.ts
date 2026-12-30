import { domainError, err, ok } from "@livespec/contracts";
import { parseReference, type Reference } from "@livespec/references";
import * as v from "valibot";

import type { QuestionContent } from "../change-ports.ts";
import { line, list, text } from "./schema.ts";

const OPTION_IDS = ["a", "b", "c", "d"] as const;

/** What a tool description says an evidence argument takes. */
export const REFERENCE_HINT =
  "Evidence takes reference texts such as `ref:change/<id>@<version>`. Copy them from a tool " +
  "result; when you have none, call search_project with the title of your change or Shaping.";

/** The arguments of `ask_question`, the same for every role. */
export const questionArgs = v.strictObject({
  question: line(1, 300),
  whyNow: text(2000),
  candidates: list(
    v.strictObject({
      label: text(200),
      consequence: text(1000),
      recommended: v.exactOptional(v.boolean()),
    }),
    2,
    4,
  ),
  evidence: list(text(400), 1, 20),
  ifLater: text(1000),
});

/**
 * Parses reference texts. The first that does not parse fails with `invalid-reference`, naming it
 * by `path` and its index and ending with the expected form.
 */
export function parseReferences(texts: readonly string[], path: string) {
  const refs: Reference[] = [];
  for (const [i, t] of texts.entries()) {
    const parsed = parseReference(t);
    if (!parsed.ok) {
      const problem = `${path}.${i}: ${parsed.error.message} ${t}`;
      return err(
        domainError("invalid-reference", `${problem}; expected ref:<kind>/<id>@<version>`),
      );
    }
    refs.push(parsed.value);
  }
  return ok(refs);
}

/** The question the arguments describe: options `a` to `d` in the order of the candidates. */
export function questionContentOf(args: v.InferOutput<typeof questionArgs>) {
  const evidence = parseReferences(args.evidence, "evidence");
  if (!evidence.ok) return evidence;
  const content: QuestionContent = {
    ask: args.question,
    whyNow: args.whyNow,
    options: args.candidates.map((c, i) => ({
      id: OPTION_IDS[i] ?? String(i),
      label: c.label,
      consequence: c.consequence,
      recommended: c.recommended ?? false,
    })),
    evidence: evidence.value,
    onLater: args.ifLater,
  };
  return ok(content);
}
