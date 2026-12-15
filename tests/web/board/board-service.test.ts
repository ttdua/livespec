import { afterEach, expect, test } from "bun:test";
import type { ProjectId } from "@livespec/contracts";
import type { ChangesService } from "@livespec/changes";
import type { ShapingsService } from "@livespec/shapings";
import type { PackList, PacksService } from "@livespec/packs";
import { InMemoryEventBus } from "@livespec/contracts/fakes";
import { createBoardStamps } from "../../../apps/web/src/lib/features/board/server/board-stamps.ts";
import { createBoardService } from "../../../apps/web/src/lib/features/board/server/board.service.ts";
import { changeRow } from "./support.ts";
import {
  P1,
  create,
  setupChanges,
  type Harness as ChangesHarness,
} from "../../../packages/changes/src/server/test-support.ts";
import {
  setupShapings,
  type Harness as ShapingsHarness,
} from "../../../packages/shapings/src/server/test-support.ts";

/** One installed pack whose version is the harness pin's version, with the bundled phase ids. */
const packList = {
  packs: [
    {
      pack: { id: "bundled", name: "bundled", source: { kind: "bundled" } },
      currentVersionId: "v1",
      versions: [
        {
          id: "v1",
          number: 1,
          sourceRevision: "r1",
          installedAt: new Date(0),
          phases: ["define", "build", "review", "ship"].map((id) => ({
            id,
            kind: "build" as const,
            gate: "self" as const,
          })),
        },
      ],
    },
  ],
  holders: [],
} satisfies PackList;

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
  const calls = { listChanges: 0, listShapings: 0, changeIssues: 0, list: 0 };
  const log: string[] = [];
  const packs: Pick<PacksService, "list"> = {
    list: async () => {
      calls.list++;
      return packList;
    },
  };
  const changes: Pick<ChangesService, "listChanges"> = {
    listChanges: (p) => {
      calls.listChanges++;
      log.push("listChanges");
      return ch!.service.listChanges(p);
    },
  };
  const shapings: Pick<ShapingsService, "listShapings" | "changeIssues"> = {
    listShapings: (p) => {
      calls.listShapings++;
      return sh!.service.listShapings(p);
    },
    changeIssues: (p) => {
      calls.changeIssues++;
      return sh!.service.changeIssues(p);
    },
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
    service: createBoardService({ changes, shapings, packs, stamps: stamped }),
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
    expect(calls).toEqual({ listChanges: 1, listShapings: 1, changeIssues: 1, list: 1 });
  });
}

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

test("groups follow a newer pinned version's flow", async () => {
  const rows = [
    changeRow(
      "on-v1",
      { stage: "started", kind: "build", phaseId: "build", versionId: "v1" },
      "running",
    ),
    changeRow(
      "on-v2",
      { stage: "started", kind: "ship", phaseId: "ship", versionId: "v2" },
      "running",
    ),
  ];
  const newer: PackList = {
    ...packList,
    packs: [
      {
        ...packList.packs[0]!,
        versions: [
          {
            ...packList.packs[0]!.versions[0]!,
            id: "v1",
            number: 1,
            phases: flowOf(["build", "ship"]),
          },
          {
            ...packList.packs[0]!.versions[0]!,
            id: "v2",
            number: 2,
            phases: flowOf(["ship", "build"]),
          },
        ],
      },
    ],
  };
  const service = createBoardService({
    changes: { listChanges: async () => rows },
    shapings: { listShapings: async () => [], changeIssues: async () => new Map() },
    packs: { list: async () => newer },
    stamps: { stamp: () => "0" },
  });
  const board = await service.read(P1);
  expect(board.changes.map((g) => g.label)).toEqual(["Ship", "Build"]);
});

function flowOf(ids: readonly string[]) {
  return ids.map((id) => ({ id, kind: "build" as const, gate: "self" as const }));
}
