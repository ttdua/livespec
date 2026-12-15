import { err, ok, type Result } from "@livespec/contracts";
import * as v from "valibot";
import type { AmendmentRequest } from "../domain/amend.ts";
import type { ContractIssue } from "../domain/unit.ts";
import { contractEntries, difficulty, pathOf } from "./validate-plan.ts";

const amendment = v.object({
  op: v.picklist(["edit", "add", "drop"], "op must be edit, add or drop"),
  unitName: v.string("unitName must be a string"),
  contract: v.optional(v.object(contractEntries)),
  difficulty: v.optional(difficulty),
  reason: v.pipe(v.string("reason must be a string"), v.nonEmpty("reason must not be empty")),
});

/** Shape check of a raw amendment request; the plan rules live in `checkAmendment`. */
export function parseAmendmentRequest(
  raw: unknown,
): Result<AmendmentRequest, readonly ContractIssue[]> {
  const parsed = v.safeParse(amendment, raw);
  if (!parsed.success) {
    return err(parsed.issues.map((i) => ({ path: pathOf(i), message: i.message })));
  }
  const { contract, difficulty: given, ...rest } = parsed.output;
  return ok({
    ...rest,
    ...(contract ? { contract } : {}),
    ...(given ? { difficulty: given } : {}),
  });
}
