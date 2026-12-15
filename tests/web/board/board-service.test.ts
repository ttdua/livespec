import { afterEach, expect, test } from "bun:test";
import type { ChangesService } from "@livespec/changes";
import type { ShapingsService } from "@livespec/shapings";
import { createBoardService } from "../../../apps/web/src/lib/features/board/server/board.service.ts";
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
  const calls = { listChanges: 0, listShapings: 0, changeIssues: 0 };
  const log: string[] = [];
  const changes: Pick<ChangesService, "listChanges" | "boardVersion"> = {
    listChanges: (p) => {
      calls.listChanges++;
      log.push("listChanges");
      return ch!.service.listChanges(p);
    },
    boardVersion: (p) => {
      log.push("boardVersion");
      return ch!.service.boardVersion(p);
    },
  };
  const shapings: Pick<ShapingsService, "listShapings" | "shapingsVersion" | "changeIssues"> = {
    listShapings: (p) => {
      calls.listShapings++;
      return sh!.service.listShapings(p);
    },
    shapingsVersion: (p) => {
      log.push("shapingsVersion");
      return sh!.service.shapingsVersion(p);
    },
    changeIssues: (p) => {
      calls.changeIssues++;
      return sh!.service.changeIssues(p);
    },
  };
  return { service: createBoardService({ changes, shapings }), calls, log };
}

for (const rows of [1, 20]) {
  test(`Board read / One and twenty rows: ${rows} row(s) make one call per source`, async () => {
    const { service, calls } = await build(rows);
    const board = await service.read(P1);
    expect(board.changes.flatMap((g) => g.rows)).toHaveLength(rows);
    expect(calls).toEqual({ listChanges: 1, listShapings: 1, changeIssues: 1 });
  });
}

test("read carries the combined version", async () => {
  const { service } = await build(1);
  const board = await service.read(P1);
  const expected = `${await ch!.service.boardVersion(P1)}.${await sh!.service.shapingsVersion(P1)}`;
  expect(board.version).toBe(expected);
  expect(await service.version(P1)).toBe(expected);
});

test("the version is read before any list", async () => {
  const { service, log } = await build(1);
  await service.read(P1);
  const lists = log.filter((x) => x === "listChanges").length;
  expect(lists).toBe(1);
  expect(log.indexOf("listChanges")).toBeGreaterThan(log.lastIndexOf("shapingsVersion"));
  expect(log.indexOf("listChanges")).toBeGreaterThan(log.lastIndexOf("boardVersion"));
});
