import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type Logger, type ProjectId } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import { ISSUE_LINK_EFFECT } from "@livespec/inputs";
import { recordingLogger } from "@livespec/inputs/testing";
import { orchestratorMigrations } from "@livespec/orchestrator/server";
import { formatChip } from "@livespec/references";
import { createTestStore } from "@livespec/store/testing";
import {
  ChangeIssuesToken,
  ChangesToken,
  EffectDispatcherToken,
  OrchestratorToken,
  RoutingLogToken,
  ShapingsToken,
  ToolCallsToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startEffects } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { MODULES } from "../support/app-modules.ts";
import { answerReview, REPO, setup } from "./support/app-setup.ts";

const chip = formatChip("#12", { kind: "issue", id: "12", version: 1 });
const issueSource = (number: number) => ({
  kind: "issue",
  number,
  version: "v1",
  title: `Issue ${number}`,
});

let current: { dispose(): Promise<void> } | undefined;
afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

async function wired(opts: { logger?: Logger; clock?: ManualClock } = {}) {
  const ts = await createTestStore<AppDatabase>({
    modules: [...MODULES, orchestratorMigrations],
  });
  const s = await setup({ ts, ...opts });
  current = {
    async dispose() {
      await s.app.dispose();
      await ts.dispose();
    },
  };
  s.forge.seedItem(REPO, { number: 12, kind: "issue", title: "Cap per IP", state: "open" });
  return {
    ...s,
    ts,
    /** Calls a tool as the project's orchestrator; returns its data. */
    async call(name: string, args: unknown) {
      const result = await s.app.resolve(ToolCallsToken).call(
        {
          sessionId: idOf("session", `orchestrator:${s.projectId}`),
          projectId: s.projectId,
          subject: { kind: "project", id: s.projectId },
          role: "orchestrator",
          taskId: "t1",
        },
        name,
        args,
      );
      if (result.outcome !== "ok") throw new Error(JSON.stringify(result));
      return result.data;
    },
    async post(text: string, key: string, projectId: ProjectId = s.projectId) {
      const posted = await s.app
        .resolve(OrchestratorToken)
        .postUserMessage({ projectId, text, key });
      if (!posted.ok) throw new Error(posted.error.code);
      return posted.value.id;
    },
  };
}

const createCap = async (s: Awaited<ReturnType<typeof wired>>) => {
  const created = await s.app
    .resolve(ChangesToken)
    .create({ projectId: s.projectId, base: "per-ip-cap", context: { summary: "Cap" } }, "user");
  if (!created.ok) throw new Error(created.error.code);
  return created.value.id;
};

const routed = (messageId: string, extra: object) => ({
  messageId,
  reason: "explicit reference",
  evidence: ["cap"],
  ...extra,
});

describe("issue link wiring", () => {
  test("Merged issues of a change", async () => {
    const s = await wired();
    const shapings = s.app.resolve(ShapingsToken);
    const opened = await shapings.open(
      { projectId: s.projectId, title: "Cap", sources: [issueSource(12), issueSource(9)] },
      "agent",
    );
    if (!opened.ok) throw new Error(opened.error.code);
    const brief = {
      changes: [{ base: "cap", intent: "Cap", scope: "api", outOfScope: "ui", covers: [12, 9] }],
    };
    const submitted = await shapings.submitBrief(opened.value.id, brief, "agent");
    if (!submitted.ok) throw new Error(submitted.error.code);
    const approved = await answerReview(s.app, opened.value.id, "approve");
    if (!approved.ok) throw new Error(approved.error.code);
    const listed = await s.app.resolve(ChangesToken).listChanges(s.projectId);
    const c1 = listed[0]!.id;
    const stored = await s.app.resolve(RoutingLogToken).record({
      projectId: s.projectId,
      messageId: "msg-9",
      routing: { decision: "attach", changeId: c1, issues: [12, 20] },
      reason: "explicit reference",
      evidence: ["x"],
    });
    expect(stored.ok).toBe(true);
    const merged = await s.app.resolve(ChangeIssuesToken)(s.projectId);
    expect(Object.fromEntries(merged)).toEqual({ [c1]: [9, 12, 20] });
  });

  test("Attach labels the issue in the wired app", async () => {
    const s = await wired();
    await startEffects(s.app);
    const change = await createCap(s);
    const messageId = await s.post(`cap ${chip}`, "k1");
    await s.call(
      "route_message",
      routed(messageId, { decision: "attach", target: `ref:change/${change}@1`, issues: [12] }),
    );
    await s.app.resolve(EffectDispatcherToken).wake();
    const issue = await s.forge.getIssue(REPO, 12);
    expect(issue.ok && issue.value.labels).toEqual(["livespec:per-ip-cap"]);
  });

  test("Failed label names the code", async () => {
    const title = "Secret per-IP cap";
    const logger = recordingLogger();
    const clock = new ManualClock(new Date(0));
    const s = await wired({ logger, clock });
    s.forge.seedItem(REPO, { number: 30, kind: "issue", title, state: "open" });
    await startEffects(s.app);
    const change = await createCap(s);
    const chip30 = formatChip("#30", { kind: "issue", id: "30", version: 1 });
    const messageId = await s.post(`cap ${chip30}`, "k1");
    // Every attempt the dispatcher makes, so it also logs the effect as failed.
    for (let i = 0; i < 3; i++) s.forge.failNext("ensureLabel", "unauthorized");
    await s.call(
      "route_message",
      routed(messageId, { decision: "attach", target: `ref:change/${change}@1`, issues: [30] }),
    );
    const dispatcher = s.app.resolve(EffectDispatcherToken);
    for (let i = 0; i < 3; i++) {
      await dispatcher.wake();
      clock.advance(60_000);
    }
    const effect = await s.ts.db
      .selectFrom("store_effects")
      .select(["state", "last_error"])
      .where("kind", "=", ISSUE_LINK_EFFECT)
      .executeTakeFirstOrThrow();
    expect(effect).toEqual({ state: "failed", last_error: "ensureLabel failed: unauthorized" });
    expect(logger.logs.map((l) => l.msg)).toContain("effect failed");
    expect(JSON.stringify(logger.logs)).not.toContain(title);
  });

  test("Duplicate issue joins the open Shaping in the wired app", async () => {
    const s = await wired();
    const shapings = s.app.resolve(ShapingsToken);
    const first = await s.post(`cap ${chip}`, "k1");
    await s.call("route_message", routed(first, { decision: "shape", title: "Rate limits" }));
    const [opened] = await shapings.listShapings(s.projectId);
    const status = await s.call("get_status", {});
    expect(status).toMatchObject({ units: [{ id: opened!.id, issues: [12] }] });
    const second = await s.post(`also cap ${chip}`, "k2");
    await s.call(
      "route_message",
      routed(second, { decision: "shape", target: `ref:shaping/${opened!.id}@1` }),
    );
    const all = await shapings.listShapings(s.projectId);
    expect(all).toHaveLength(1);
    expect(all[0]!.sources.flatMap((x) => (x.kind === "message" ? [x.messageId] : []))).toEqual([
      first,
      second,
    ]);
  });
});
