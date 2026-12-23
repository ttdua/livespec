import { afterEach, expect, test } from "bun:test";
import type { ProjectId } from "@livespec/contracts";
import type { ChangesService } from "@livespec/changes";
import type { ChangeIssuesRead } from "@livespec/orchestrator";
import type { ShapingsService } from "@livespec/shapings";
import type { PacksService, PinnedFlow } from "@livespec/packs";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { createBoardStamps } from "../../../apps/web/src/lib/features/board/server/board-stamps.ts";
import { createBoardService } from "../../../apps/web/src/lib/features/board/server/board.service.ts";
import { changeRow } from "./support.ts";
import {
  P1,
  create,
  setupChanges,
  type Harness as ChangesHarness,
} from "../../../packages/changes/tests/server/test-support.ts";
import {
  setupShapings,
  type Harness as ShapingsHarness,
} from "../../../packages/shapings/tests/server/test-support.ts";

/** Flows of installed versions; the harness pin's version is `v1`. */
const flowFixtures: readonly PinnedFlow[] = [
  { id: "v0", number: 0, phaseIds: ["define"] },
  { id: "v1", number: 1, phaseIds: ["define", "build", "review", "ship"] },
  { id: "v2", number: 2, phaseIds: ["define", "ship", "build"] },
  { id: "v3", number: 3, phaseIds: ["ship"] },
  { id: "v4", number: 4, phaseIds: ["build"] },
];

/** A packs fake that records each call's ids and answers from `flowFixtures`. */
function fakePacks(calls: (readonly string[])[]): Pick<PacksService, "flows"> {
  return {
    flows: async (ids) => {
      calls.push(ids);
      return flowFixtures.filter((f) => ids.includes(f.id));
    },
  };
}

let ch: ChangesHarness | undefined;
let sh: ShapingsHarness | undefined;

afterEach(async () => {
  await ch?.dispose();
  await sh?.dispose();
  ch = undefined;
  sh = undefined;
});

async function build(rows: number) {
  ch = await setupChanges();
  sh = await setupShapings();
  for (let i = 0; i < rows; i++) await create(ch, `change-${i}`);
  const calls = { listChanges: 0, listShapings: 0, changeIssues: 0, flows: 0 };
  const log: string[] = [];
  const flowCalls: (readonly string[])[] = [];
  const inner = fakePacks(flowCalls);
  const packs: Pick<PacksService, "flows"> = {
    flows: (ids) => {
      calls.flows++;
      return inner.flows(ids);
    },
  };
  const changes: Pick<ChangesService, "listChanges"> = {
    listChanges: (p) => {
      calls.listChanges++;
      log.push("listChanges");
      return ch!.service.listChanges(p);
    },
  };
  const shapings: Pick<ShapingsService, "listShapings"> = {
    listShapings: (p) => {
      calls.listShapings++;
      return sh!.service.listShapings(p);
    },
  };
  const changeIssues: ChangeIssuesRead = (p) => {
    calls.changeIssues++;
    return sh!.service.changeIssues(p);
  };
  const bus = new InMemoryEventBus();
  const stamps = createBoardStamps(bus, "e");
  const stamped = {
    stamp: (p: ProjectId) => {
      log.push("stamp");
      return stamps.stamp(p);
    },
  };
  return {
    service: createBoardService({ changes, shapings, changeIssues, packs, stamps: stamped }),
    calls,
    log,
    bus,
  };
}

for (const rows of [1, 20]) {
  test(`Board read / One and twenty rows: ${rows} row(s) make one call per source`, async () => {
    const { service, calls } = await build(rows);
    const board = await service.read(P1);
    expect(board.changes.flatMap((g) => g.rows)).toHaveLength(rows);
    expect(calls).toEqual({ listChanges: 1, listShapings: 1, changeIssues: 1, flows: 1 });
  });
}

test("an attached issue shows as #12 on its change row", async () => {
  const row = changeRow("per-ip-cap", { stage: "not-started" }, "running");
  const board = await createBoardService({
    changes: { listChanges: async () => [row] },
    shapings: { listShapings: async () => [] },
    changeIssues: async () => new Map([[row.id, [12]]]),
    packs: fakePacks([]),
    stamps: { stamp: () => "0" },
  }).read(P1);
  expect(board.changes.flatMap((g) => g.rows).map((r) => r.refs)).toEqual([["#12"]]);
});

test("read carries the event stamp of the project", async () => {
  const { service } = await build(1);
  const board = await service.read(P1);
  expect(board.version).toBe("e.0");
  expect(await service.version(P1)).toBe("e.0");
});

test("the stamp is read before any list", async () => {
  const { service, log } = await build(1);
  await service.read(P1);
  expect(log.indexOf("stamp")).toBeLessThan(log.indexOf("listChanges"));
});

const onV1 = changeRow(
  "on-v1",
  { stage: "started", kind: "build", phaseId: "build", versionId: "v1" },
  "running",
);
const onV2 = (name: string) =>
  changeRow(name, { stage: "started", kind: "ship", phaseId: "ship", versionId: "v2" }, "running");

function boardOf(rows: ReturnType<typeof changeRow>[], flowCalls: (readonly string[])[]) {
  return createBoardService({
    changes: { listChanges: async () => rows },
    shapings: { listShapings: async () => [] },
    changeIssues: async () => new Map(),
    packs: fakePacks(flowCalls),
    stamps: { stamp: () => "0" },
  });
}

test("groups follow a newer pinned version's flow", async () => {
  const board = await boardOf([onV1, onV2("on-v2")], []).read(P1);
  expect(board.changes.map((g) => g.label)).toEqual(["Ship", "Build"]);
});

test("Board read / Packs read names only the pinned versions", async () => {
  const closed = changeRow(
    "old",
    { stage: "closed", outcome: "merged", versionId: "v0" },
    "running",
  );
  const flowCalls: (readonly string[])[] = [];
  const inReview = changeRow(
    "c",
    { stage: "started", kind: "review", phaseId: "review", versionId: "v1" },
    "running",
  );
  const board = await boardOf([onV2("a"), onV2("b"), inReview, closed], flowCalls).read(P1);
  expect(flowCalls).toHaveLength(1);
  expect(flowCalls[0]!.toSorted()).toEqual(["v1", "v2"]);
  expect(board.changes.map((g) => g.label)).toEqual(["Ship", "Review", "Closed"]);
});

test("no started change still makes one flows call with no id", async () => {
  const flowCalls: (readonly string[])[] = [];
  await boardOf([changeRow("n", { stage: "not-started" }, "running")], flowCalls).read(P1);
  expect(flowCalls).toEqual([[]]);
});
