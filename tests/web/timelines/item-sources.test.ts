import { afterEach, expect, test } from "bun:test";
import { stackVersions } from "../../../apps/web/src/lib/features/dialogs/server/item.service.ts";
import { timelineStepId } from "../../../apps/web/src/lib/features/timelines/domain.ts";
import { createTimelineSources } from "../../../apps/web/src/lib/features/timelines/server/item-sources.ts";
import { must, started } from "../../../packages/changes/tests/server/test-support.ts";
import { setupTimelines, type TimelinesHarness } from "./service-support.ts";

let h: TimelinesHarness | undefined;
afterEach(async () => {
  await h?.dispose();
  h = undefined;
});

async function setup() {
  h = await setupTimelines();
  const change = await started(h.ch, "per-ip-cap");
  return { h, id: change.id, sources: createTimelineSources(h.service, h.stamps) };
}

test("the sources load the items of their kind", async () => {
  const t = await setup();
  expect([...t.sources.keys()]).toEqual(["change", "shaping", "session", "timeline-step"]);
  const item = await t.sources.get("change")?.load(t.id);
  expect(item).toMatchObject({ ref: { kind: "change", id: t.id }, title: "per-ip-cap" });
  expect(await t.sources.get("change")?.version?.(t.id)).toBe(item?.version ?? "");
  expect(await t.sources.get("shaping")?.load(t.id)).toBeNull();
  expect(await t.sources.get("session")?.version?.("nope")).toBeNull();
});

test("a timeline step loads and never signals", async () => {
  const t = await setup();
  const source = t.sources.get("timeline-step");
  const id = timelineStepId({ kind: "change", id: t.id }, "s1");
  expect((await source?.load(id))?.ref).toEqual({ kind: "timeline-step", id });
  expect(source?.version).toBeUndefined();
  let signals = 0;
  const off = source?.watch(id, () => (signals += 1));
  must(await t.h.ch.service.pause(t.id, "user"));
  expect(signals).toBe(0);
  off?.();
});

test("the stack's stream follows the change without loading it", async () => {
  const t = await setup();
  const abort = new AbortController();
  const stream = stackVersions(t.sources, [{ kind: "change", id: t.id }], abort.signal);
  const first = (await stream.next()).value;
  const calls = await t.h.callsOf(async () => {
    const next = stream.next();
    must(await t.h.ch.service.pause(t.id, "user"));
    expect((await next).value).not.toEqual(first);
  });
  expect(Object.keys(calls)).toEqual(["changes.get"]);
  abort.abort();
  await stream.return(undefined);
});
