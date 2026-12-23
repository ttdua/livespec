import { afterEach, describe, expect, test } from "bun:test";
import { nextEntry } from "../../src/server/next-entry.ts";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

let current: OrchestratorTestbed | undefined;
const setup = async () => (current = await setupOrchestrator());
afterEach(() => current?.dispose());

describe("nextEntry", () => {
  test("without a given list the current issues are kept", async () => {
    const s = await setup();
    expect(await nextEntry(s.deps, { decision: "reply", issues: [12] })).toEqual({
      issues: [12],
      keepLinks: false,
    });
    expect(await nextEntry(s.deps, { decision: "reply", issues: [] })).toEqual({
      issues: [],
      keepLinks: false,
    });
    expect(await nextEntry(s.deps, { decision: "reply" })).toStrictEqual({ keepLinks: false });
  });

  test("a given list, also an empty one, replaces them", async () => {
    const s = await setup();
    const reply = { decision: "reply", issues: [12] } as const;
    expect((await nextEntry(s.deps, reply, [7])).issues).toEqual([7]);
    expect((await nextEntry(s.deps, reply, [])).issues).toEqual([]);
  });

  test("links are kept only when the routing being left is attached to a closed change", async () => {
    const s = await setup();
    const kept = async (stage: "not-started" | "started" | "closed") => {
      const changeId = s.changes.add({ id: stage, projectId: P1, stage });
      return (await nextEntry(s.deps, { decision: "attach", changeId })).keepLinks;
    };
    expect(await kept("not-started")).toBe(false);
    expect(await kept("started")).toBe(false);
    expect(await kept("closed")).toBe(true);
    expect((await nextEntry(s.deps, { decision: "shape" })).keepLinks).toBe(false);
  });
});
