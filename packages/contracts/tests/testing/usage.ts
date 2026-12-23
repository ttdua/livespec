import { describe, expect, test } from "bun:test";
import { idOf } from "../../src/kernel/ids.ts";
import type { UsagePort, UsageRecord } from "../../src/ports/usage/port.ts";

export type UsageSubject = { usage: UsagePort };

const PROJECT = idOf("project", "proj-a");
const OTHER_PROJECT = idOf("project", "proj-b");
const CHANGE = idOf("change", "chg-1");
const OTHER_CHANGE = idOf("change", "chg-2");
const THIRD_CHANGE = idOf("change", "chg-3");
const SESSION = idOf("session", "ses-1");
const OTHER_SESSION = idOf("session", "ses-2");

function day(n: number): Date {
  return new Date(Date.UTC(2026, 0, n));
}

function usageRecord(id: string, at: Date, overrides: Partial<UsageRecord> = {}): UsageRecord {
  return {
    id: idOf("usage-record", id),
    at,
    projectId: PROJECT,
    role: "implementer",
    modelId: "model-x",
    tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
    durationMs: 100,
    ...overrides,
  };
}

/** Behaviour every `UsagePort` must satisfy; run against each adapter and fake. */
export function describeUsageContract(
  label: string,
  setup: () => UsageSubject | Promise<UsageSubject>,
) {
  describe(`Usage contract: ${label}`, () => {
    test("records list in ascending time order for one change", async () => {
      const { usage } = await setup();
      await usage.record(usageRecord("u3", day(3), { changeId: CHANGE }));
      await usage.record(usageRecord("u1", day(1), { changeId: CHANGE }));
      await usage.record(usageRecord("u2", day(2), { changeId: CHANGE }));
      await usage.record(usageRecord("u9", day(2), { changeId: OTHER_CHANGE }));
      const listed = await usage.list({ changeId: CHANGE });
      expect(listed.map((r) => r.id)).toEqual(
        ["u1", "u2", "u3"].map((id) => idOf("usage-record", id)),
      );
    });

    test("filters by project", async () => {
      const { usage } = await setup();
      await usage.record(usageRecord("a1", day(1), { projectId: PROJECT }));
      await usage.record(usageRecord("b1", day(1), { projectId: OTHER_PROJECT }));
      const listed = await usage.list({ projectId: PROJECT });
      expect(listed.map((r) => r.id)).toEqual([idOf("usage-record", "a1")]);
    });

    test("filters by session and half-open time range", async () => {
      const { usage } = await setup();
      await usage.record(usageRecord("s1d1", day(1), { sessionId: SESSION }));
      await usage.record(usageRecord("s1d2", day(2), { sessionId: SESSION }));
      await usage.record(usageRecord("s1d3", day(3), { sessionId: SESSION }));
      await usage.record(usageRecord("s2d2", day(2), { sessionId: OTHER_SESSION }));
      const listed = await usage.list({ sessionId: SESSION, from: day(2), to: day(3) });
      expect(listed.map((r) => r.id)).toEqual([idOf("usage-record", "s1d2")]);
    });

    test("filters by many changes", async () => {
      const { usage } = await setup();
      await usage.record(usageRecord("c1", day(1), { changeId: CHANGE }));
      await usage.record(usageRecord("c2", day(2), { changeId: OTHER_CHANGE }));
      await usage.record(usageRecord("c3", day(3), { changeId: THIRD_CHANGE }));
      await usage.record(usageRecord("none", day(4)));
      const listed = await usage.list({ changeIds: [CHANGE, OTHER_CHANGE] });
      expect(listed.map((r) => r.id)).toEqual(["c1", "c2"].map((id) => idOf("usage-record", id)));
    });

    test("changeIds with project filter combines with AND", async () => {
      const { usage } = await setup();
      await usage.record(usageRecord("p-a", day(1), { changeId: CHANGE, projectId: PROJECT }));
      await usage.record(
        usageRecord("p-b", day(2), { changeId: OTHER_CHANGE, projectId: OTHER_PROJECT }),
      );
      await usage.record(
        usageRecord("p-c", day(3), { changeId: THIRD_CHANGE, projectId: PROJECT }),
      );
      const listed = await usage.list({
        changeIds: [CHANGE, OTHER_CHANGE],
        projectId: PROJECT,
      });
      expect(listed.map((r) => r.id)).toEqual([idOf("usage-record", "p-a")]);
    });

    test("changeId and changeIds combine with AND", async () => {
      const { usage } = await setup();
      await usage.record(usageRecord("and-1", day(1), { changeId: CHANGE }));
      await usage.record(usageRecord("and-2", day(2), { changeId: OTHER_CHANGE }));
      const listed = await usage.list({ changeId: CHANGE, changeIds: [OTHER_CHANGE] });
      expect(listed).toEqual([]);
    });

    test("empty changeIds matches nothing", async () => {
      const { usage } = await setup();
      await usage.record(usageRecord("e1", day(1), { changeId: CHANGE }));
      expect(await usage.list({ changeIds: [] })).toEqual([]);
    });

    test("recording the same record twice lists it once", async () => {
      const { usage } = await setup();
      const record = usageRecord("dup", day(1));
      expect((await usage.record(record)).ok).toBe(true);
      expect((await usage.record(record)).ok).toBe(true);
      expect(await usage.list({})).toHaveLength(1);
    });

    test("same id with different tokens is a conflict and leaves the record unchanged", async () => {
      const { usage } = await setup();
      const original = usageRecord("clash", day(1));
      await usage.record(original);
      const result = await usage.record(
        usageRecord("clash", day(1), {
          tokens: { input: 99, output: 0, cacheRead: 0, cacheWrite: 0 },
        }),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("conflict");
      const listed = await usage.list({});
      expect(listed).toEqual([original]);
    });

    test("retention deletes records older than the cutoff and counts them", async () => {
      const { usage } = await setup();
      await usage.record(usageRecord("old", day(1)));
      await usage.record(usageRecord("mid", day(50)));
      await usage.record(usageRecord("new", day(100)));
      await usage.record(usageRecord("edge", day(8)));
      expect(await usage.deleteBefore(day(8))).toBe(1);
      const remaining = await usage.list({});
      expect(remaining.map((r) => r.id)).toEqual(
        ["edge", "mid", "new"].map((id) => idOf("usage-record", id)),
      );
    });
  });
}
