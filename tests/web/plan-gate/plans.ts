import { idOf } from "@livespec/contracts";
import type { UnitView } from "@livespec/units";
import type { PlanUnitView } from "../../../apps/web/src/lib/features/plan-gate/domain.ts";

export const changeId = idOf("change", "per-ip-cap");
export const REQUIREMENT_ID = idOf("doc", "req-cap");
export const names: ReadonlyMap<string, string> = new Map([[REQUIREMENT_ID, "Per-IP cap"]]);

type Over = Partial<Omit<UnitView, "contract" | "classification">> & {
  contract?: Partial<UnitView["contract"]>;
  classification?: Partial<UnitView["classification"]>;
};

/** A stored unit `name` with a red base run, covering the scenario `Over cap`. */
export const storedUnit = (name: string, over: Over = {}): UnitView => {
  const { contract, classification, ...rest } = over;
  return {
    id: idOf("unit", `u-${name}`),
    changeId,
    name,
    version: 1,
    position: 0,
    digest: "d",
    dropped: false,
    budgetFrom: 0,
    status: "blocked",
    reasons: [],
    round: 0,
    budget: 3,
    receipts: [],
    baseRun: {
      state: "finished",
      result: { outcome: "red", exitCode: 1, outputTail: "1 failing" },
    },
    contract: {
      covers: [REQUIREMENT_ID],
      scenarios: [{ requirementId: REQUIREMENT_ID, name: "Over cap" }],
      files: [`src/${name}.ts`],
      depends: [],
      verify: `bun test ${name}`,
      ...contract,
    },
    classification: {
      difficulty: "low",
      tags: [],
      buildMode: "subagent",
      buildModeBy: "main-agent",
      ...classification,
    },
    ...rest,
  };
};

/** The shown unit `name`. */
export const shownUnit = (name: string, over: Partial<PlanUnitView> = {}): PlanUnitView => ({
  id: `u-${name}`,
  name,
  target: `unit/u-${name}`,
  covers: 1,
  after: [],
  files: [`src/${name}.ts`],
  verify: `bun test ${name}`,
  covered: [],
  difficulty: "low",
  tags: [],
  inferred: [],
  buildMode: "subagent",
  proposedBy: "main-agent",
  run: { state: "red", output: "" },
  ...over,
});
