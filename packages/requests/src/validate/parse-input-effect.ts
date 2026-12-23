import {
  domainError,
  err,
  idOf,
  ok,
  parseId,
  type DomainError,
  type RequestId,
  type Result,
} from "@livespec/contracts";
import * as v from "valibot";
import { triggerOf, type PlannedInput } from "../domain/decision.ts";

const filled = v.pipe(v.string(), v.minLength(1));

const schema = v.object({
  requestId: v.pipe(
    v.string(),
    v.check((s) => parseId("request", s).ok),
    v.transform((s) => idOf("request", s)),
  ),
  input: v.object({
    class: v.picklist(["answer", "instruction"]),
    key: filled,
    text: v.string(),
    trigger: v.optional(v.object({ kind: v.picklist(["gate", "answer"]), id: filled })),
  }),
});

/** The request and the planned Input of a `requests.input` effect payload. */
export function parseInputEffect(
  payload: unknown,
): Result<{ requestId: RequestId; input: PlannedInput }, DomainError<"malformed-payload">> {
  const parsed = v.safeParse(schema, payload);
  if (!parsed.success) {
    return err(domainError("malformed-payload", "malformed requests.input payload"));
  }
  const { requestId, input } = parsed.output;
  const { trigger, ...planned } = input;
  return ok({ requestId, input: { ...planned, ...triggerOf(trigger) } });
}
