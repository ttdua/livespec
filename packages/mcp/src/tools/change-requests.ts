import { ok, type Result } from "@livespec/contracts";
import * as v from "valibot";

import type { GateArg, MainAgentPorts } from "../change-ports.ts";
import { defineTool, type AnyTool, type ToolError } from "../domain/tool.ts";
import { changeCallerOf, changeStateCheck } from "./change-state.ts";
import { failed } from "./port-errors.ts";
import {
  parseReferences,
  questionArgs,
  questionContentOf,
  REFERENCE_HINT,
} from "./question-args.ts";
import { line, list, text } from "./schema.ts";

const ROLES = ["main"] as const;

const references = v.exactOptional(list(text(400), 0, 20), []);

const gateArgs = v.strictObject({
  ask: line(1, 300),
  whyNow: text(2000),
  ifLater: text(1000),
  claims: v.exactOptional(
    list(v.strictObject({ text: text(2000), evidence: references }), 0, 20),
    [],
  ),
  evidence: references,
});

type Claim = GateArg["claims"][number];

function parseClaims(
  claims: v.InferOutput<typeof gateArgs>["claims"],
): Result<readonly Claim[], ToolError> {
  const parsed: Claim[] = [];
  for (const [i, claim] of claims.entries()) {
    const evidence = parseReferences(claim.evidence, `claims.${i}.evidence`);
    if (!evidence.ok) return evidence;
    parsed.push({ text: claim.text, evidence: evidence.value });
  }
  return ok(parsed);
}

function requestGateTool({ states, requests }: MainAgentPorts): AnyTool {
  return defineTool({
    name: "request_gate",
    description:
      "Ask the user to approve the gate of the current phase iteration, with claims and their " +
      "evidence: the Define gate in a specify phase, the Plan gate in a plan phase. The change " +
      "and its document and spec delta, or its plan and units, are cited for you. " +
      "Call it again to revise the open gate. plan-not-ready lists what keeps the plan from the " +
      "user, and its details say whether a message follows. " +
      REFERENCE_HINT,
    roles: ROLES,
    args: gateArgs,
    check: changeStateCheck(states, "request_gate"),
    async run(ctx, args) {
      const claims = parseClaims(args.claims);
      if (!claims.ok) return claims;
      const evidence = parseReferences(args.evidence, "evidence");
      if (!evidence.ok) return evidence;
      const requested = await requests.gate(changeCallerOf(ctx), {
        ask: args.ask,
        whyNow: args.whyNow,
        ifLater: args.ifLater,
        claims: claims.value,
        evidence: evidence.value,
      });
      if (requested.ok) return ok(requested.value);
      return requested.error.code === "plan-not-ready" ? requested : failed(requested.error);
    },
  });
}

function askQuestionTool({ states, requests }: MainAgentPorts): AnyTool {
  return defineTool({
    name: "ask_question",
    description:
      "Ask the user a non-blocking question about the change, with 2 to 4 candidate answers, " +
      "evidence references and what you will do until it is answered. " +
      REFERENCE_HINT,
    roles: ROLES,
    args: questionArgs,
    check: changeStateCheck(states, "ask_question"),
    async run(ctx, args) {
      const content = questionContentOf(args);
      if (!content.ok) return content;
      const asked = await requests.question(changeCallerOf(ctx), content.value);
      return asked.ok ? ok(asked.value) : failed(asked.error);
    },
  });
}

export function createChangeRequestTools(ports: MainAgentPorts): readonly AnyTool[] {
  return [requestGateTool(ports), askQuestionTool(ports)];
}
