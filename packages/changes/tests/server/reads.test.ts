import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import type { StatusReason } from "../../src/domain/change.ts";
import {
  P1,
  codeOf,
  countingRepos,
  create,
  moveTo,
  must,
  rowOf,
  setupChanges,
  started,
  type Harness,
} from "./test-support.ts";

let current: Harness | undefined;
const setup = async (options?: Parameters<typeof setupChanges>[0]) =>
  (current = await setupChanges(options));
afterEach(() => current?.dispose());

const statusOf = async (h: Harness, id: ChangeId) => (await rowOf(h, id)).status;

const signal = (code: StatusReason["code"], detail: string = code): StatusReason => ({
  code,
  detail,
});

describe("Change list read", () => {
  test("One call, every status", async () => {
    const counting = countingRepos();
    const h = await setup({ repos: counting.repos });
    const dep = await create(h, "dep-0");
    await create(h, "c-0", { dependsOn: [dep.id] });
    const measure = async () => {
      const calls = h.signals.calls.length;
      const before = counting.count();
      const rows = await h.service.listChanges(P1);
      return {
        rows,
        queries: counting.count() - before,
        signalCalls: h.signals.calls.length - calls,
      };
    };
    const one = await measure();
    for (let n = 1; n < 20; n++) await create(h, `c-${n}`, { dependsOn: [dep.id] });
    const twenty = await measure();
    expect(one.rows).toHaveLength(2);
    expect(twenty.rows).toHaveLength(21);
    expect(twenty.queries).toBe(one.queries);
    expect(one.signalCalls).toBe(1);
    expect(twenty.signalCalls).toBe(1);
    for (const row of twenty.rows) expect(row.status.reasons.length).toBeGreaterThan(0);
    expect(twenty.rows.every((r) => !("context" in r))).toBe(true);
  });

  test("rows are ordered by creation time and an unknown project is empty", async () => {
    const h = await setup();
    const first = await create(h, "first");
    h.clock.advance(1000);
    const second = await create(h, "second");
    expect((await h.service.listChanges(P1)).map((r) => r.id)).toEqual([first.id, second.id]);
    expect(await h.service.listChanges(idOf("project", "nope"))).toEqual([]);
  });
});

describe("Change list read / Last update time", () => {
  test("Last update time", async () => {
    const h = await setup();
    const at = (hour: number, minute: number) =>
      h.clock.set(new Date(Date.UTC(2026, 11, 20, hour, minute)));
    at(10, 0);
    const first = await create(h, "first");
    at(10, 5);
    must(await h.service.start(first.id, "user"));
    at(10, 20);
    must(await h.service.pause(first.id, "user"));
    at(10, 10);
    const second = await create(h, "second");
    const rows = await h.service.listChanges(P1);
    expect(rows.find((r) => r.id === first.id)?.updatedAt).toEqual(
      new Date(Date.UTC(2026, 11, 20, 10, 20)),
    );
    expect(rows.find((r) => r.id === second.id)?.updatedAt).toEqual(
      new Date(Date.UTC(2026, 11, 20, 10, 10)),
    );
  });
});

describe("Status reasons and derived status", () => {
  test("Signals and the change both give reasons", async () => {
    const h = await setup();
    const change = await started(h, "x");
    h.signals.set(P1, change.id, [signal("system-problem", "worktree-dirty")]);
    expect(await statusOf(h, change.id)).toEqual({
      status: "blocked",
      reasons: [{ code: "system-problem", detail: "worktree-dirty" }],
    });
  });

  test("Precedence and every reason", async () => {
    const h = await setup();
    const change = await started(h, "x");
    must(await h.service.pause(change.id, "user"));
    h.signals.set(P1, change.id, [signal("external-wait", "ci"), signal("open-request", "r-1")]);
    const status = await statusOf(h, change.id);
    expect(status.status).toBe("waiting-for-you");
    expect(status.reasons.map((r) => r.code)).toEqual(["open-request", "paused", "external-wait"]);
  });

  test("Blocked beats paused", async () => {
    const h = await setup({ rules: { dependencyBlock: "start", planGate: "always" } });
    const change = await started(h, "x");
    const dep = await create(h, "dep");
    must(await h.service.setDependencies(change.id, [dep.id], "user"));
    must(await h.service.pause(change.id, "user"));
    expect(await statusOf(h, change.id)).toEqual({
      status: "blocked",
      reasons: [{ code: "dependency-not-merged", changeId: dep.id }, { code: "paused" }],
    });
  });

  test("Each status from its reason", async () => {
    const h = await setup();
    const codes = [
      "open-request",
      "system-problem",
      "worker-running",
      "external-wait",
      "work-queued",
    ] as const;
    const bySignal = [];
    for (const code of codes) {
      const change = await started(h, `s-${code}`);
      h.signals.set(P1, change.id, [signal(code)]);
      bySignal.push(change.id);
    }
    const paused = await started(h, "paused");
    must(await h.service.pause(paused.id, "user"));
    const ready = await create(h, "ready");
    const statuses = [];
    for (const id of bySignal) statuses.push((await statusOf(h, id)).status);
    statuses.splice(2, 0, (await statusOf(h, paused.id)).status);
    statuses.push((await statusOf(h, ready.id)).status);
    expect(statuses).toEqual([
      "waiting-for-you",
      "blocked",
      "paused",
      "running",
      "waiting-external",
      "queued",
      "ready",
    ]);
  });

  test("Precedence of the lower statuses", async () => {
    const h = await setup();
    const a = await started(h, "a");
    const b = await started(h, "b");
    const c = await started(h, "c");
    h.signals.set(P1, a.id, [
      signal("work-queued"),
      signal("external-wait"),
      signal("worker-running"),
    ]);
    h.signals.set(P1, b.id, [signal("work-queued"), signal("external-wait")]);
    h.signals.set(P1, c.id, [signal("work-queued")]);
    const statuses = [];
    for (const id of [a.id, b.id, c.id]) statuses.push((await statusOf(h, id)).status);
    expect(statuses).toEqual(["running", "waiting-external", "queued"]);
  });

  test("Idle started change", async () => {
    const h = await setup();
    const change = await started(h, "x");
    expect(await statusOf(h, change.id)).toEqual({
      status: "running",
      reasons: [{ code: "in-progress" }],
    });
  });

  test("Abandoned dependency under build", async () => {
    const h = await setup();
    const dep = await create(h, "dep");
    const change = await create(h, "x", { dependsOn: [dep.id] });
    must(await h.service.abandon(dep.id, "user"));
    expect(await statusOf(h, change.id)).toEqual({
      status: "blocked",
      reasons: [{ code: "dependency-abandoned", changeId: dep.id }],
    });
  });

  test("Closed changes", async () => {
    const h = await setup();
    const merged = await started(h, "merged");
    await moveTo(h, merged.id, "ship");
    h.gates.approve(merged.id, "ship", 1);
    must(await h.service.recordMerge(merged.id, "abc"));
    const abandoned = await create(h, "abandoned");
    must(await h.service.abandon(abandoned.id, "user"));
    expect(await statusOf(h, merged.id)).toEqual({ status: "done", reasons: [] });
    expect(await statusOf(h, abandoned.id)).toEqual({ status: "abandoned", reasons: [] });
  });
});

describe("Timeline", () => {
  test("Repeated phase is a new row", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "build");
    must(await h.service.returnToPhase(change.id, { phaseId: "define", reason: "redo" }, "agent"));
    await moveTo(h, change.id, "plan");
    const rows = (await h.service.timeline(change.id))
      .filter((s) => s.kind === "phase-entered" || s.kind === "phase-returned")
      .map((s) => [s.kind, s.phaseId, s.iteration, s.reason]);
    expect(rows).toEqual([
      ["phase-entered", "define", 1, undefined],
      ["phase-entered", "plan", 1, undefined],
      ["phase-entered", "build", 1, undefined],
      ["phase-returned", "define", 2, "redo"],
      ["phase-entered", "plan", 2, undefined],
    ]);
    const seqs = (await h.service.timeline(change.id)).map((s) => s.seq);
    expect(seqs).toEqual(seqs.toSorted((a, b) => a - b));
  });

  test("rows carry the actor given by the caller", async () => {
    const h = await setup();
    const change = await create(h, "x");
    must(await h.service.setPriority(change.id, "low", "application"));
    expect((await h.service.timeline(change.id)).map((s) => s.actor)).toEqual([
      "user",
      "application",
    ]);
  });
});

describe("Board version", () => {
  test("Every change event bumps the version", async () => {
    const h = await setup();
    expect(await h.service.boardVersion(P1)).toBe(0);
    const change = await create(h, "x");
    h.sessions.failNext();
    must(await h.service.start(change.id, "user"));
    must(await h.service.ensureMainSession(change.id));
    must(await h.service.setPriority(change.id, "high", "user"));
    expect(await h.service.boardVersion(P1)).toBe(4);
    h.deltas.add(change.id);
    expect(codeOf(await h.service.nextPhase(change.id, "agent"))).toBe("phase-incomplete");
    expect(await h.service.boardVersion(P1)).toBe(4);
  });
});

describe("Priority and slot order", () => {
  test("Slot order", async () => {
    const h = await setup();
    const at = (hour: number) => h.clock.set(new Date(Date.UTC(2026, 11, 20, hour)));
    at(10);
    const a = await started(h, "a");
    at(11);
    const b = await started(h, "b", { priority: "urgent" });
    at(9);
    const c = await started(h, "c");
    const d = await started(h, "d", { priority: "urgent" });
    must(await h.service.pause(d.id, "user"));
    expect(await h.service.slotOrder(P1)).toEqual([b.id, c.id, a.id]);
  });
});

describe("Scope rule", () => {
  test("Scope state follows the phases left", async () => {
    const h = await setup();
    const change = await started(h, "x");
    expect(must(await h.service.scopeOf(change.id))).toBe("before-define-approved");
    await moveTo(h, change.id, "plan");
    expect(must(await h.service.scopeOf(change.id))).toBe("define-approved");
    await moveTo(h, change.id, "build");
    expect(must(await h.service.scopeOf(change.id))).toBe("plan-approved");
    must(await h.service.returnToPhase(change.id, { phaseId: "plan", reason: "r" }, "agent"));
    expect(must(await h.service.scopeOf(change.id))).toBe("define-approved");
    must(await h.service.returnToPhase(change.id, { phaseId: "define", reason: "r" }, "agent"));
    expect(must(await h.service.scopeOf(change.id))).toBe("before-define-approved");
  });

  test("scopeOf an unknown change is change-not-found", async () => {
    const h = await setup();
    expect(codeOf(await h.service.scopeOf(idOf("change", "nope")))).toBe("change-not-found");
  });
});

const merge = async (h: Harness, base: string) => {
  const change = await started(h, base);
  await moveTo(h, change.id, "ship");
  h.gates.approve(change.id, "ship", 1);
  must(await h.service.recordMerge(change.id, "abc"));
  return change;
};

describe("Recently closed changes read", () => {
  const DAY = 86_400_000;
  const now = Date.UTC(2026, 11, 26);

  test("Only changes closed in the period", async () => {
    const h = await setup();
    const at = (ms: number) => h.clock.set(new Date(ms));
    at(now - 30 * DAY);
    await merge(h, "merged-30");
    at(now - 14 * DAY);
    must(await h.service.abandon((await create(h, "abandoned-14")).id, "user"));
    at(now - 5 * DAY);
    must(await h.service.abandon((await create(h, "abandoned-5")).id, "user"));
    at(now - 3 * DAY);
    await merge(h, "merged-3");
    await create(h, "open");
    at(now);
    const closed = await h.service.listClosedSince(P1, new Date(now - 14 * DAY));
    expect(closed.map((c) => [c.name, c.outcome, c.closedAt.getTime()])).toEqual([
      ["merged-3", "merged", now - 3 * DAY],
      ["abandoned-5", "abandoned", now - 5 * DAY],
      ["abandoned-14", "abandoned", now - 14 * DAY],
    ]);
  });

  test("Older closed changes add no query", async () => {
    const counting = countingRepos();
    const h = await setup({ repos: counting.repos });
    const at = (ms: number) => h.clock.set(new Date(ms));
    at(now);
    await merge(h, "recent");
    at(now - 30 * DAY);
    must(await h.service.abandon((await create(h, "older-0")).id, "user"));
    const measure = async () => {
      const before = counting.count();
      const rows = await h.service.listClosedSince(P1, new Date(now - 14 * DAY));
      return { rows, queries: counting.count() - before };
    };
    const one = await measure();
    for (let n = 1; n <= 49; n++) {
      must(await h.service.abandon((await create(h, `older-${n}`)).id, "user"));
    }
    const fifty = await measure();
    expect(one.rows).toHaveLength(1);
    expect(fifty.rows).toEqual(one.rows);
    expect(fifty.queries).toBe(one.queries);
  });
});

describe("Open change list read", () => {
  test("Same rows as the full list", async () => {
    const h = await setup();
    await create(h, "not-started");
    await started(h, "started");
    await merge(h, "merged");
    const abandoned = await create(h, "abandoned");
    must(await h.service.abandon(abandoned.id, "user"));
    const open = await h.service.listOpenChanges(P1);
    const expected = (await h.service.listChanges(P1)).filter((r) => r.state.stage !== "closed");
    expect(open).toHaveLength(2);
    expect(open).toEqual(expected);
  });

  test("Closed changes add no query", async () => {
    const counting = countingRepos();
    const h = await setup({ repos: counting.repos });
    await create(h, "open-0");
    await started(h, "open-1");
    must(await h.service.abandon((await create(h, "closed-0")).id, "user"));
    const measure = async () => {
      const calls = h.signals.calls.length;
      const before = counting.count();
      const rows = await h.service.listOpenChanges(P1);
      return {
        rows,
        queries: counting.count() - before,
        signalCalls: h.signals.calls.length - calls,
      };
    };
    const few = await measure();
    for (let n = 1; n <= 49; n++) {
      must(await h.service.abandon((await create(h, `closed-${n}`)).id, "user"));
    }
    const many = await measure();
    expect(few.rows).toHaveLength(2);
    expect(many.rows).toEqual(few.rows);
    expect(many.queries).toBe(few.queries);
    expect(few.signalCalls).toBe(1);
    expect(many.signalCalls).toBe(few.signalCalls);
  });

  test("Dependency on a merged change", async () => {
    const h = await setup();
    const dep = await merge(h, "dep");
    const change = await create(h, "x", { dependsOn: [dep.id] });
    const open = (await h.service.listOpenChanges(P1)).find((r) => r.id === change.id);
    expect(open?.status).toEqual(await statusOf(h, change.id));
  });

  test("Unknown project", async () => {
    const h = await setup();
    expect(await h.service.listOpenChanges(idOf("project", "nobody"))).toEqual([]);
  });
});

describe("Preview of change names", () => {
  test("Names in creation order", async () => {
    const h = await setup();
    await create(h, "rate-limit");
    const previewed = await h.service.previewNames(P1, ["rate-limit", "per-ip-cap", "rate-limit"]);
    expect(previewed).toEqual(["rate-limit-2", "per-ip-cap", "rate-limit-3"]);
    const created = [
      await create(h, "rate-limit"),
      await create(h, "per-ip-cap"),
      await create(h, "rate-limit"),
    ];
    expect(created.map((c) => c.name)).toEqual([...previewed]);
  });

  test("Preview reserves nothing", async () => {
    const h = await setup();
    expect(await h.service.previewNames(P1, ["audit-log"])).toEqual(["audit-log"]);
    expect(await h.service.previewNames(P1, ["audit-log"])).toEqual(["audit-log"]);
    expect(await h.service.listChanges(P1)).toEqual([]);
  });

  test("a 41-character base used twice gets a cut suffix", async () => {
    const h = await setup();
    const base = "a".repeat(20) + "-" + "b".repeat(20);
    expect(base).toHaveLength(41);
    await create(h, base);
    const [first, second] = await h.service.previewNames(P1, [base, base]);
    expect(first).toBe(base.slice(0, 39).replace(/-+$/, "") + "-2");
    expect(second?.endsWith("-3")).toBe(true);
    expect((second ?? "").length).toBeLessThanOrEqual(41);
  });
});
