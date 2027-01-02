import { ok, parseId } from "@livespec/contracts";
import * as v from "valibot";

import type { MainAgentPorts } from "../change-ports.ts";
import { defineTool, type AnyTool } from "../domain/tool.ts";
import { changeCallerOf, changeStateCheck } from "./change-state.ts";
import { failed } from "./port-errors.ts";
import { line } from "./schema.ts";

const ROLES = ["main"] as const;

const returnArgs = v.strictObject({
  phase: line(1, 200),
  reason: v.pipe(v.string(), v.minLength(1), v.maxLength(2000)),
  stuckRequestId: v.exactOptional(
    v.pipe(
      v.string(),
      v.check((s) => parseId("request", s).ok, "must be a request id"),
    ),
  ),
});

function nextPhaseTool({ states, moves }: MainAgentPorts): AnyTool {
  return defineTool({
    name: "next_phase",
    description:
      "Move the change exactly one phase forward. phase-incomplete lists every failing " +
      "condition in its details.",
    roles: ROLES,
    args: v.strictObject({}),
    check: changeStateCheck(states, "next_phase"),
    async run(ctx) {
      const moved = await moves.next(changeCallerOf(ctx));
      return moved.ok ? ok(moved.value) : moved;
    },
  });
}

function returnToPhaseTool({ states, moves }: MainAgentPorts): AnyTool {
  return defineTool({
    name: "return_to_phase",
    description:
      "Return the change to an earlier phase id, with the reason. Over the iterations cap the " +
      "result is stuck-raised with a request id and the change does not move.",
    roles: ROLES,
    args: returnArgs,
    check: changeStateCheck(states, "return_to_phase"),
    async run(ctx, args) {
      const moved = await moves.back(changeCallerOf(ctx), args);
      return moved.ok ? ok(moved.value) : failed(moved.error);
    },
  });
}

export function createChangeMoveTools(ports: MainAgentPorts): readonly AnyTool[] {
  return [nextPhaseTool(ports), returnToPhaseTool(ports)];
}
