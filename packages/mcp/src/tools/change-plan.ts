import { BUILD_MODES, CAPABILITY_TAGS, DIFFICULTIES, ok } from "@livespec/contracts";
import * as v from "valibot";

import type { MainAgentPorts, PlannedUnitArg } from "../change-ports.ts";
import { defineTool, type AnyTool } from "../domain/tool.ts";
import { changeCallerOf, changeStateCheck } from "./change-state.ts";
import { list, text } from "./schema.ts";

const id = text(400);
const unbounded = v.string();
const scenarioName = v.pipe(v.string(), v.minLength(1));

const unit = v.strictObject({
  name: text(200),
  covers: list(id, 0, 50),
  scenarios: list(v.strictObject({ requirement: id, name: scenarioName }), 0, 200),
  files: list(unbounded, 0, 200),
  depends: list(text(200), 0, 30),
  verify: unbounded,
  difficulty: v.picklist(DIFFICULTIES),
  tags: v.exactOptional(list(v.picklist(CAPABILITY_TAGS), 0, CAPABILITY_TAGS.length)),
  buildMode: v.exactOptional(v.picklist(BUILD_MODES)),
});

const planArgs = v.strictObject({ units: list(unit, 1, 30) });

export function createChangePlanTool({ states, plans }: MainAgentPorts): AnyTool {
  return defineTool({
    name: "write_plan",
    description:
      "Write the whole plan, 1 to 30 units in plan order; units left out are dropped. " +
      "`covers` and `requirement` take requirement ids, `verify` is one command that must fail " +
      "on the base. The answer holds each unit with its build mode and base run, the scenarios " +
      "no unit covers, whether a message follows and the plan's reference.",
    roles: ["main"],
    args: planArgs,
    check: changeStateCheck(states, "write_plan"),
    async run(ctx, args) {
      const units: readonly PlannedUnitArg[] = args.units;
      const written = await plans.write(changeCallerOf(ctx), units);
      return written.ok ? ok(written.value) : written;
    },
  });
}
