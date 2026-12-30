import { describe, expect, test } from "bun:test";
import { decideAuthoring, type Change, type ChangeState } from "@livespec/changes";
import { idOf, PHASE_KINDS } from "@livespec/contracts";
import { changeToolRefusal, type ChangeToolState } from "@livespec/mcp";

const at = new Date(0);

const changeIn = (state: ChangeState): Change => ({
  id: idOf("change", "c1"),
  projectId: idOf("project", "p1"),
  name: "cap",
  createdAt: at,
  priority: "normal",
  dependsOn: [],
  context: { summary: "s", references: [], notes: [] },
  state,
  version: 1,
});

type Case = Readonly<{
  name: string;
  change: Change;
  view: ChangeToolState;
  approved: boolean;
}>;

const unstarted: readonly Case[] = [
  {
    name: "not started",
    change: changeIn({ stage: "not-started" }),
    view: { stage: "not-started" },
    approved: false,
  },
  {
    name: "closed",
    change: changeIn({ stage: "closed", closedAt: at, outcome: { kind: "abandoned" } }),
    view: { stage: "closed" },
    approved: false,
  },
];

const started: readonly Case[] = PHASE_KINDS.flatMap((kind) =>
  [false, true].flatMap((paused) =>
    [false, true].map((approved): Case => ({
      name: `${kind}, paused ${paused}, approved ${approved}`,
      change: changeIn({
        stage: "started",
        pin: { packId: "pk", versionId: "v1", number: 1 },
        phase: { phaseId: kind, kind, iteration: 1 },
        paused,
        mainSessionOpened: true,
        startedAt: at,
        changeIterations: 0,
        leftPlan: false,
        phaseIterations: {},
      }),
      view: {
        stage: "started",
        paused,
        phase: { id: kind, kind, iteration: 1, gate: "human" },
        gateApproved: approved,
      },
      approved,
    })),
  ),
);

describe("Rules agree with the changes module", () => {
  for (const { name, change, view, approved } of [...unstarted, ...started]) {
    test(`Rules agree with the changes module: ${name}`, () => {
      const allowed = decideAuthoring(change, approved).ok;
      for (const tool of ["write_change_document", "edit_spec_delta"] as const) {
        expect(changeToolRefusal(tool, view) === undefined).toBe(allowed);
      }
    });
  }
});
