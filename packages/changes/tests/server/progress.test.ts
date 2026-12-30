import { afterEach, describe, expect, test } from "bun:test";
import { codeOf, create, must, setupChanges, started, type Harness } from "./test-support.ts";

let current: Harness | undefined;
const setup = async () => (current = await setupChanges());
afterEach(() => current?.dispose());

const report = { text: "spec written", mark: "ready" } as const;

describe("Agent progress on a change", () => {
  test("Progress is recorded", async () => {
    const h = await setup();
    const change = await started(h, "x");
    must(await h.service.recordProgress(change.id, report, "agent"));
    expect((await h.service.timeline(change.id)).at(-1)).toMatchObject({
      kind: "progress",
      reason: "spec written",
      detail: "ready",
      phaseId: "define",
      phaseKind: "specify",
      iteration: 1,
      actor: "agent",
    });
    expect(must(await h.service.get(change.id))).toEqual(change);
    expect(h.bus.published.at(-1)).toMatchObject({
      type: "change.step-recorded",
      payload: { changeId: change.id, step: "progress" },
    });
  });

  test("Progress on a closed change", async () => {
    const h = await setup();
    const change = await started(h, "x");
    must(await h.service.abandon(change.id, "user"));
    const rows = await h.service.timeline(change.id);
    expect(codeOf(await h.service.recordProgress(change.id, report, "agent"))).toBe(
      "change-closed",
    );
    expect(await h.service.timeline(change.id)).toEqual(rows);
  });

  test("Blank progress text is refused and no row is added", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const rows = await h.service.timeline(change.id);
    const blank = { ...report, text: "  \n " };
    const refused = await h.service.recordProgress(change.id, blank, "agent");
    expect(refused).toMatchObject({
      ok: false,
      error: { code: "invalid-change", details: { issues: [{ path: "text" }] } },
    });
    expect(await h.service.timeline(change.id)).toEqual(rows);
  });

  test("Progress text is stored trimmed", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const padded = { ...report, text: "  spec written \n" };
    must(await h.service.recordProgress(change.id, padded, "agent"));
    expect((await h.service.timeline(change.id)).at(-1)?.reason).toBe("spec written");
  });

  test("Progress is recorded while the change is paused", async () => {
    const h = await setup();
    const change = await started(h, "x");
    must(await h.service.pause(change.id, "user"));
    must(await h.service.recordProgress(change.id, report, "agent"));
    expect((await h.service.timeline(change.id)).at(-1)?.kind).toBe("progress");
  });

  test("A change that is not started takes no progress", async () => {
    const h = await setup();
    const draft = await create(h, "draft");
    expect(codeOf(await h.service.recordProgress(draft.id, report, "agent"))).toBe("not-started");
  });
});
