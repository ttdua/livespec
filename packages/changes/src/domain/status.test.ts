import { describe, expect, test } from "bun:test";
import type { ChangeId, ChangeStatus } from "@livespec/contracts";
import type { StatusReason } from "./change.ts";
import { deriveStatus } from "./status.ts";
import { cid, closedAbandoned, closedMerged, notStarted, startedAt } from "./testkit.ts";

type Ctx = Parameters<typeof deriveStatus>[1];
const ctx = (over: Partial<Ctx> = {}): Ctx => ({
  dependencies: new Map(),
  dependencyBlock: "build",
  waitingForDeps: false,
  signals: [],
  ...over,
});
const sig = (code: StatusReason["code"], detail?: string): StatusReason =>
  detail ? { code, detail } : { code };
const codes = (r: ReturnType<typeof deriveStatus>) => r.reasons.map((x) => x.code);
const dep = (
  state: "open" | "merged" | "abandoned",
): ReadonlyMap<ChangeId, "open" | "merged" | "abandoned"> => new Map([[cid("d1"), state]]);
const withDep = (c = startedAt("build")) => ({ ...c, dependsOn: [cid("d1")] });

describe("deriveStatus", () => {
  test("one reason maps to one status", () => {
    const table: [StatusReason["code"], ChangeStatus][] = [
      ["open-request", "waiting-for-you"],
      ["system-problem", "blocked"],
      ["worker-running", "running"],
      ["external-wait", "waiting-external"],
      ["work-queued", "queued"],
    ];
    for (const [code, status] of table) {
      expect(deriveStatus(startedAt("build"), ctx({ signals: [sig(code)] })).status).toBe(status);
    }
    expect(deriveStatus(startedAt("build", { state: { paused: true } }), ctx()).status).toBe(
      "paused",
    );
    expect(deriveStatus(notStarted(), ctx())).toEqual({
      status: "ready",
      reasons: [{ code: "ready" }],
    });
  });

  test("precedence and listing every reason", () => {
    const c = startedAt("build", { state: { paused: true } });
    const r = deriveStatus(c, ctx({ signals: [sig("external-wait", "ci"), sig("open-request")] }));
    expect(r.status).toBe("waiting-for-you");
    expect(codes(r)).toEqual(["open-request", "paused", "external-wait"]);
  });

  test("blocked beats paused", () => {
    const c = withDep(startedAt("build", { state: { paused: true } }));
    const r = deriveStatus(c, ctx({ dependencies: dep("open"), dependencyBlock: "start" }));
    expect(r.status).toBe("blocked");
    expect(r.reasons).toEqual([
      { code: "dependency-not-merged", changeId: cid("d1") },
      { code: "paused" },
    ]);
  });

  test("lower statuses", () => {
    const c = startedAt("build");
    const all = [sig("work-queued"), sig("external-wait"), sig("worker-running")];
    expect(deriveStatus(c, ctx({ signals: all })).status).toBe("running");
    expect(deriveStatus(c, ctx({ signals: all.slice(0, 2) })).status).toBe("waiting-external");
    expect(deriveStatus(c, ctx({ signals: all.slice(0, 1) })).status).toBe("queued");
  });

  test("idle started change is running with in-progress", () => {
    expect(deriveStatus(startedAt("build"), ctx())).toEqual({
      status: "running",
      reasons: [{ code: "in-progress" }],
    });
  });

  test("system-problem signal is the only reason", () => {
    const r = deriveStatus(
      startedAt("build"),
      ctx({ signals: [sig("system-problem", "worktree-dirty")] }),
    );
    expect(r.reasons).toEqual([{ code: "system-problem", detail: "worktree-dirty" }]);
  });

  test("main session missing blocks", () => {
    const { mainSession: _d, ...rest } = startedAt("build").state as Extract<
      ReturnType<typeof startedAt>["state"],
      { stage: "started" }
    >;
    const r = deriveStatus(notStarted({ state: rest }), ctx());
    expect(r).toEqual({ status: "blocked", reasons: [{ code: "main-session-missing" }] });
  });

  test("abandoned dependency blocks even under build", () => {
    const r = deriveStatus(withDep(notStarted()), ctx({ dependencies: dep("abandoned") }));
    expect(r).toEqual({
      status: "blocked",
      reasons: [{ code: "dependency-abandoned", changeId: cid("d1") }],
    });
  });

  test("unmerged dependency under build blocks only after a recorded wait", () => {
    expect(deriveStatus(withDep(), ctx({ dependencies: dep("open") })).status).toBe("running");
    const waiting = deriveStatus(
      withDep(),
      ctx({ dependencies: dep("open"), waitingForDeps: true }),
    );
    expect(codes(waiting)).toEqual(["dependency-not-merged"]);
    expect(
      deriveStatus(withDep(), ctx({ dependencies: dep("merged"), waitingForDeps: true })).status,
    ).toBe("running");
  });

  test("not started with an unmerged dependency under start is blocked, not ready", () => {
    const r = deriveStatus(
      withDep(notStarted()),
      ctx({ dependencies: dep("open"), dependencyBlock: "start" }),
    );
    expect(codes(r)).toEqual(["dependency-not-merged"]);
  });

  test("closed changes", () => {
    expect(deriveStatus(closedMerged(), ctx({ signals: [sig("open-request")] }))).toEqual({
      status: "done",
      reasons: [],
    });
    expect(deriveStatus(closedAbandoned(), ctx())).toEqual({ status: "abandoned", reasons: [] });
  });
});
