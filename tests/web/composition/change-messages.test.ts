import { afterEach, describe, expect, test } from "bun:test";
import { sqliteChangeRepositories } from "@livespec/changes";
import { FakeGateStatus } from "@livespec/changes/fakes";
import { idOf, type ChangeId, type ProjectId, type SessionId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { noUnitIssues } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-gates.ts";
import {
  ChangesToken,
  ClockToken,
  EffectDispatcherToken,
  EventBusToken,
  IdGeneratorToken,
  InputQueueToken,
  ProjectsToken,
  StoreToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startEffects } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { seedChange, until } from "../support/sessions.ts";
import { isIdle, restartHarness, stateOf } from "./support/restarts.ts";

const harness = restartHarness();
afterEach(() => harness.cleanUp());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

const queuedFor = async (app: Scope, sessionId: SessionId, part: string) =>
  (await app.resolve(InputQueueToken).list({ sessionId })).filter((i) =>
    i.idempotencyKey.includes(part),
  );

/** Waits for one pass of the pool's scheduler, which any resumed change starts. */
const schedulerPass = (app: Scope, projectId: ProjectId) =>
  app.resolve(EventBusToken).publish([
    {
      id: app.resolve(IdGeneratorToken).next("event"),
      type: "change.resumed",
      occurredAt: app.resolve(ClockToken).now(),
      projectId,
      payload: { changeId: idOf("change", "unrelated") },
    },
  ]);

describe("messages that wake the main agent", () => {
  test("Resume wakes an idle main session through the outbox", async () => {
    const { app, port, changeId, s1 } = await harness.briefed();
    await startEffects(app);
    const changes = app.resolve(ChangesToken);
    must(await changes.pause(changeId, "user"));
    must(await changes.resume(changeId, "user"));
    await until(
      () => port.delivered(s1).some((i) => i.text.includes("The change was resumed.")),
      "resume message",
    );
    expect(await queuedFor(app, s1, ":resumed:")).toMatchObject([{ class: "instruction" }]);
  });

  /** The briefed change waits in `define` for a change that is ready to merge. */
  async function waiting() {
    const gates = new FakeGateStatus();
    const world = await harness.briefed({
      gateStatus: gates,
      unitsExitCheck: noUnitIssues,
      reviewsExitCheck: noUnitIssues,
    });
    const { app, projectId, changeId } = world;
    await startEffects(app);
    const project = must(await app.resolve(ProjectsToken).get(projectId));
    must(
      await app
        .resolve(ProjectsToken)
        .changeSettings(projectId, project.settings.version, { dependencyBlock: "start" }),
    );
    const store = app.resolve(StoreToken);
    const stored = await sqliteChangeRepositories(store).get(changeId);
    if (stored?.state.stage !== "started") throw new Error("the change is not started");
    const dependency: ChangeId = await seedChange(store, projectId, "base-api", {
      ...stored.state,
      mainSessionOpened: false,
      phase: { phaseId: "ship", kind: "ship", iteration: 1 },
    });
    gates.approve(dependency, "ship", 1);
    const changes = app.resolve(ChangesToken);
    must(await changes.setDependencies(changeId, [dependency], "user"));
    const refused = await changes.nextPhase(changeId, "agent");
    expect(refused.ok ? "moved" : refused.error.code).toBe("phase-incomplete");
    return { ...world, changes, dependency };
  }

  test("Last dependency is merged: an idle agent starts a turn", async () => {
    const { app, port, s1, changes, dependency } = await waiting();
    must(await changes.recordMerge(dependency, "abc"));
    await until(
      () => port.delivered(s1).some((i) => i.text.includes("dependency base-api is merged")),
      "dependency message",
    );
    expect(await queuedFor(app, s1, ":unblocked:")).toMatchObject([{ class: "signal" }]);
  });

  test("Interrupted agent is not woken by a merge", async () => {
    const { app, port, projectId, changeId, s1, changes, dependency } = await waiting();
    const queue = app.resolve(InputQueueToken);
    const write = (text: string) =>
      queue.enqueue({
        projectId,
        sessionId: s1,
        class: "instruction",
        text,
        idempotencyKey: `test:${text}`,
      });
    must(await write("go"));
    await until(async () => (await stateOf(app, changeId, s1)) === "running", "running");
    must(await changes.interrupt(changeId, "user"));
    await until(isIdle(app, changeId, s1), "interrupted");
    const before = port.delivered(s1).length;

    must(await changes.recordMerge(dependency, "abc"));
    await app.resolve(EffectDispatcherToken).wake();
    await schedulerPass(app, projectId);
    expect(await queuedFor(app, s1, ":unblocked:")).toMatchObject([{ state: "queued" }]);
    expect(await stateOf(app, changeId, s1)).toBe("idle");
    expect(port.delivered(s1)).toHaveLength(before);

    must(await write("continue please"));
    await until(() => port.delivered(s1).length >= before + 2, "both messages");
    const texts = port
      .delivered(s1)
      .slice(before)
      .map((i) => i.text);
    expect(texts.filter((t) => t.includes("continue please"))).toHaveLength(1);
    expect(texts.filter((t) => t.includes("dependency base-api is merged"))).toHaveLength(1);
  });
});
