import { afterEach, expect, test } from "bun:test";
import {
  create,
  P1,
  P2,
  setupChanges,
  type Harness as ChangesHarness,
} from "../../../packages/changes/tests/server/test-support.ts";
import {
  open as openShaping,
  setupShapings,
  type Harness as ShapingsHarness,
} from "../../../packages/shapings/tests/server/test-support.ts";
import { itemPageUrl } from "../../../apps/web/src/lib/features/timelines/server/item-page.ts";

let ch: ChangesHarness | undefined;
let sh: ShapingsHarness | undefined;
afterEach(async () => {
  await ch?.dispose();
  await sh?.dispose();
  ch = sh = undefined;
});

async function setup() {
  ch = await setupChanges();
  sh = await setupShapings();
  const { id: changeId } = await create(ch, "per-ip-cap");
  const { id: shapingId } = await openShaping(sh);
  return { deps: { changes: ch.service, shapings: sh.service }, changeId, shapingId };
}

test("Old change link opens the dialog", async () => {
  const { deps, changeId, shapingId } = await setup();
  expect(await itemPageUrl(deps, { projectId: P1, kind: "change", id: changeId })).toBe(
    `/projects/${P1}?d=change:${changeId}`,
  );
  expect(await itemPageUrl(deps, { projectId: P1, kind: "shaping", id: shapingId })).toBe(
    `/projects/${P1}/shapings?d=shaping:${shapingId}`,
  );
});

test("Item of another project", async () => {
  const { deps, changeId, shapingId } = await setup();
  expect(await itemPageUrl(deps, { projectId: P2, kind: "change", id: changeId })).toBeUndefined();
  expect(
    await itemPageUrl(deps, { projectId: P2, kind: "shaping", id: shapingId }),
  ).toBeUndefined();
});

test("an unknown or malformed id, or the id of the other kind, has no page", async () => {
  const { deps, changeId } = await setup();
  for (const id of ["nope", "a b"]) {
    expect(await itemPageUrl(deps, { projectId: P1, kind: "change", id })).toBeUndefined();
    expect(await itemPageUrl(deps, { projectId: P1, kind: "shaping", id })).toBeUndefined();
  }
  expect(await itemPageUrl(deps, { projectId: P1, kind: "shaping", id: changeId })).toBeUndefined();
});
