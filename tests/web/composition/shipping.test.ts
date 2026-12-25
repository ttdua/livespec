import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PhaseExitCheck } from "@livespec/changes";
import { testAppConfig } from "@livespec/config/testing";
import type { Scope } from "@livespec/di";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { ManualScheduler, recordingLogger } from "@livespec/usage/testing";
import { boardSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/board-seed-ports.ts";
import { seedBoardScenario } from "../../../apps/web/src/lib/features/dev-fixture/server/board-seed.ts";
import {
  devFixtureAdapters,
  fixtureHandles,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";
import {
  resetAppScopeForTest,
  setDevComposer,
} from "../../../apps/web/src/lib/server/composition/app-scope.ts";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  ChangesToken,
  DurableDocsToken,
  EffectDispatcherToken,
  ForgeItemsToken,
  ProjectsToken,
  ReferenceSearchToken,
  ShippingToken,
  StoreToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { startForgeItems } from "../../../apps/web/src/lib/server/composition/wire-forge-items.ts";
import { startShipping } from "../../../apps/web/src/lib/server/composition/wire-shipping.ts";
import { REPO, setup } from "./support/app-setup.ts";
import { must, shippingWorld, TOKEN } from "./support/shipping-world.ts";

let current: { dispose(): Promise<void> } | undefined;
afterEach(async () => {
  await current?.dispose();
  current = undefined;
});

async function world(opts: Parameters<typeof shippingWorld>[0] = {}) {
  const w = await shippingWorld(opts);
  current = w;
  return w;
}
type World = Awaited<ReturnType<typeof world>>;

const issueOf = async (w: World, n = 1) => must(await w.forge.getIssue(REPO, n));
const branchesOf = async (w: World) =>
  must(await w.git.listWorktrees(w.clonePath)).map((t) => t.branch);

describe("shipping in the wired app", () => {
  test("Approved gate opens a pull request in the wired app", async () => {
    const w = await world();
    const id = await w.shipReady({ issues: [1], delta: true });

    const pull = await w.publish(id);

    const listed = must(await w.forge.listOpenItems(REPO));
    expect(listed.filter((i) => i.kind === "pull-request")).toHaveLength(1);
    const pr = must(await w.forge.getPullRequest(REPO, pull.number));
    expect(pr).toMatchObject({
      head: "livespec/per-ip-cap",
      base: "main",
      title: "per-ip-cap: Cap requests per IP",
      headSha: must(await w.git.resolveRef(w.clonePath, "livespec/per-ip-cap")),
    });
    expect(pr.body).toContain("- Added requirement: Per-IP cap");
    expect(pr.body).toContain("Refs #1");
    const status = await w.rowOf(id);
    expect(status?.reasons).toEqual([
      { code: "external-wait", detail: `CI running on PR #${pull.number}` },
    ]);
  });

  test("an answer that is no approved Ship gate publishes nothing", async () => {
    const w = await world();
    const id = await w.shipReady();
    const asked: string[] = [];
    w.shipping.publishApproved = async (changeId) => void asked.push(changeId);
    const answered: string[] = [];
    w.bus.subscribe("request.answered", ({ payload }) => void answered.push(payload.optionId));
    await w.answerQuestion(id, "approve");
    expect(answered).toEqual(["approve"]);
    // Disposal waits for the handler.
    await w.dispose();
    current = undefined;
    expect(asked).toEqual([]);
  });

  test("Unapproved gate publishes nothing", async () => {
    const w = await world();
    const id = await w.shipReady();
    await w.openShipGate(id);
    await w.shipping.sync();
    expect(await w.shipmentOf(id)).toBeUndefined();
    const items = must(await w.forge.listOpenItems(REPO));
    expect(items.filter((i) => i.kind === "pull-request")).toEqual([]);
  });

  test("Merged change in the wired app", async () => {
    const logger = recordingLogger();
    const w = await world({ logger });
    const id = await w.shipReady({ issues: [1], delta: true });
    await w.publish(id);

    const merged = await w.merge(id);
    const effects = await w.runEffects();

    expect(merged.stage).toBe("merged");
    expect(effects).toEqual(["shipping.clean-up:done", "shipping.close-issues:done"]);
    expect(await w.rowOf(id)).toEqual({ status: "done", reasons: [] });
    const living = await w.docs.living(w.projectId);
    expect(living.map((i) => i.kind)).toEqual(["capability", "requirement"]);
    expect(await w.docs.delta(id)).toEqual([]);
    expect((await issueOf(w)).state).toBe("closed");
    expect(await branchesOf(w)).toEqual(["main"]);
    expect(w.forgeSide.deletedBranches).toEqual(["livespec/per-ip-cap"]);
    const logged = JSON.stringify(logger.entries);
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain("Per-IP cap");
    expect(logger.entries.filter((e) => e.level === "error")).toEqual([]);
  });

  test("the docs check blocks a merge of invalid docs", async () => {
    const w = await world();
    const id = await w.shipReady();
    const content = { term: "Cap", definition: "" };
    const target = { projectId: w.projectId, changeId: id, op: "add" } as const;
    must(await w.docs.writeDelta({ ...target, kind: "glossary-term", content }));
    await w.publish(id);
    expect(must(await w.changes.mergeIssues(id)).map((i) => i.code)).toEqual(["invalid-docs"]);
  });

  test("exit checks report in spec order: units, reviews, shipping, passed", async () => {
    const issuing = (code: string): PhaseExitCheck => ({
      issues: async ({ phase }) =>
        phase.kind === "ship" ? [{ source: "check", code, message: code }] : [],
    });
    const w = await world({
      exitChecks: {
        unitsExitCheck: issuing("units"),
        reviewsExitCheck: issuing("reviews"),
        phaseExitChecks: [issuing("passed")],
      },
    });
    const id = await w.shipReady();
    const target = { projectId: w.projectId, changeId: id, op: "add" } as const;
    const content = { term: "Cap", definition: "" };
    must(await w.docs.writeDelta({ ...target, kind: "glossary-term", content }));
    const issuesNow = async () => must(await w.changes.mergeIssues(id)).map((i) => i.code);
    expect(await issuesNow()).toEqual([
      "gate-not-approved",
      "units",
      "reviews",
      "invalid-docs",
      "passed",
    ]);
  });

  test("Abandoned change in the wired app", async () => {
    const w = await world();
    const id = await w.shipReady({ issues: [1], delta: true });
    const pull = await w.publish(id);
    expect(await w.docs.locks(w.projectId)).not.toEqual([]);

    must(await w.changes.abandon(id, "user"));
    expect(await w.runEffects()).toEqual(["shipping.release:done"]);

    expect(await w.docs.locks(w.projectId)).toEqual([]);
    expect(must(await w.forge.getPullRequest(REPO, pull.number)).state).toBe("closed");
    const issue = await issueOf(w);
    expect([issue.state, issue.labels]).toEqual(["open", []]);
  });

  test("Next worktree starts from the merged code", async () => {
    const w = await world();
    const a = await w.shipReady({ name: "first" });
    const b = await w.create("second", [a]);
    expect((await w.changes.start(b, "user")).ok).toBe(false);
    await w.publish(a);
    const merged = await w.merge(a);
    if (merged.stage !== "merged") throw new Error(merged.stage);

    must(await w.changes.start(b, "user"));

    const contains = await w.git.isAncestor(w.worktreeOf("second"), merged.mergeSha, "HEAD");
    expect(must(contains)).toBe(true);
  });

  test("Main clone cannot be fast-forwarded", async () => {
    const w = await world();
    const a = await w.shipReady({ name: "first" });
    const b = await w.create("second", [a]);
    await w.publish(a);
    await w.git.writeFile(w.clonePath, "local.ts", "local");
    must(await w.git.commitAll(w.clonePath, { message: "local work" }));

    const landing = await w.merge(a);

    const problem = { step: "main-clone", code: "not-fast-forward" };
    expect(landing).toMatchObject({ stage: "landing", problem });
    expect(must(await w.changes.get(a)).state.stage).toBe("started");
    expect((await w.rowOf(b))?.reasons).toEqual([{ code: "dependency-not-merged", changeId: a }]);
    expect((await w.rowOf(b))?.status).not.toBe("ready");
    expect((await w.changes.start(b, "user")).ok).toBe(false);

    must(await w.git.fetch(w.clonePath, { username: "octo", token: TOKEN }));
    must(await w.git.merge(w.clonePath, "origin/main", { message: "keep the local work" }));
    await w.pushByHand(w.clonePath, "main");
    await w.shipping.sync();

    expect(await w.shipmentOf(a)).toMatchObject({ stage: "merged" });
    expect(await w.rowOf(a)).toEqual({ status: "done", reasons: [] });
    expect((await w.rowOf(b))?.status).toBe("ready");
  });

  test("Stop between the merge and the record", async () => {
    const w = await world();
    const id = await w.shipReady({ delta: true });
    await w.publish(id);
    w.forgeSide.afterMerge = async () => {
      throw new Error("stopped");
    };
    await expect(w.merge(id)).rejects.toThrow("stopped");
    expect((await w.shipmentOf(id))?.stage).toBe("merging");
    expect(await w.docs.living(w.projectId)).toEqual([]);

    const app = await w.restart();
    const shipping = app.resolve(ShippingToken);
    await shipping.sync();
    await shipping.sync();

    const [shipment] = await shipping.shipments(w.projectId);
    expect(shipment?.stage).toBe("merged");
    expect(must(await app.resolve(ChangesToken).get(id)).state).toMatchObject({
      stage: "closed",
      outcome: { kind: "merged" },
    });
    const docs = app.resolve(DurableDocsToken);
    const living = await docs.living(w.projectId);
    expect(living.map((i) => i.kind)).toEqual(["capability", "requirement"]);
    for (const item of living) {
      const history = must(await docs.history(w.projectId, item.id));
      expect(history.map((v) => v.version)).toEqual([1]);
    }
  });

  test("Code under the export message", async () => {
    const w = await world();
    const branch = "livespec/per-ip-cap";
    const exportMessage = "docs(specs): export per-ip-cap";
    const id = await w.shipReady();
    const failedOnce = w.stored(id, (s) => s.problem?.code === "unavailable");
    w.forge.failNext("createPullRequest", "unavailable");
    await w.approveShipGate(id);
    await failedOnce;
    const approved = await w.remoteHead(branch);

    await w.commit("per-ip-cap", "src/a.ts", exportMessage);
    await w.shipping.sync();

    expect(await w.shipmentOf(id)).toMatchObject({
      stage: "publishing",
      problem: { step: "publish", code: "approval-outdated" },
    });
    expect(await w.remoteHead(branch)).toBe(approved);

    const { number } = await w.publish(id);
    const main = await w.remoteHead("main");
    const headSha = await w.commit("per-ip-cap", "src/a.ts.bak", exportMessage);
    await w.pushByHand(w.worktreeOf("per-ip-cap"), branch);
    w.forge.setChecks(REPO, number, [{ name: "ci", state: "success" }]);
    const refused = await w.shipping.merge({
      changeId: id,
      actor: "user",
      headSha,
      confirmed: true,
    });

    expect(refused.ok ? "ok" : refused.error.code).toBe("head-moved");
    expect(must(await w.forge.getPullRequest(REPO, number))).toMatchObject({
      state: "open",
      headSha,
    });
    expect(await w.remoteHead("main")).toBe(main);
    expect((await w.shipmentOf(id))?.stage).toBe("open");
  });

  test("Issue with another open change stays open", async () => {
    const w = await world();
    const a = await w.shipReady({ name: "first", issues: [1] });
    await w.shipReady({ name: "second", issues: [1] });
    await w.publish(a);
    await w.merge(a);
    expect(await w.runEffects()).toEqual(["shipping.clean-up:done", "shipping.close-issues:done"]);
    const issue = await issueOf(w);
    expect([issue.state, issue.comments]).toEqual(["open", []]);
  });

  test("a connection removed while landing blocks the change until it is connected again", async () => {
    const w = await world();
    const id = await w.shipReady({ issues: [1] });
    await w.publish(id);
    w.forgeSide.afterMerge = () => w.disconnect();

    const landing = await w.merge(id);

    const problem = { step: "main-clone", code: "unavailable" };
    expect(landing).toMatchObject({ stage: "landing", problem });
    await w.shipping.sync();
    expect(await w.shipmentOf(id)).toMatchObject({ stage: "landing", problem });
    expect((await w.rowOf(id))?.status).toBe("blocked");
    const abandoned = await w.changes.abandon(id, "user");
    expect(abandoned.ok ? "abandoned" : abandoned.error.code).toBe("merge-in-progress");

    await w.connect();
    await w.shipping.sync();

    expect(await w.rowOf(id)).toEqual({ status: "done", reasons: [] });
  });

  test("a connection removed after the merge keeps the work after the close", async () => {
    const w = await world();
    const id = await w.shipReady({ issues: [1] });
    await w.publish(id);
    await w.merge(id);
    await w.disconnect();
    expect(await w.runEffects()).toEqual([
      "shipping.clean-up:pending",
      "shipping.close-issues:pending",
    ]);
    await w.connect();
    w.clock.advance(60_000);
    expect(await w.runEffects()).toEqual(["shipping.clean-up:done", "shipping.close-issues:done"]);
    expect((await issueOf(w)).state).toBe("closed");
  });

  test("shipping and changes resolve each other in either order", async () => {
    const orders: ((app: Scope) => unknown)[] = [
      (app) => app.resolve(ShippingToken),
      async (app) => {
        const [project] = await app.resolve(ProjectsToken).list();
        if (project === undefined) throw new Error("no project");
        // The status signals are the first use of shipping.
        await app.resolve(ChangesToken).listChanges(project.id);
      },
      (app) => app.resolve(EffectDispatcherToken),
    ];
    for (const first of orders) {
      const w = await world({ before: first });
      const id = await w.shipReady();
      await w.publish(id);
      await w.merge(id);
      expect((await w.rowOf(id))?.status).toBe("done");
      await w.dispose();
      current = undefined;
    }
  });
});

describe("shipping with the reference index and the forge items", () => {
  test("a requirement added by a merged change is found by the reference search", async () => {
    const w = await world();
    const id = await w.shipReady({ delta: true });
    await w.publish(id);
    const search = () => w.app.resolve(ReferenceSearchToken).search(w.projectId, "req:per-ip");
    expect(await search()).toEqual([]);

    await w.merge(id);

    expect((await search()).map((r) => [r.kind, r.title, r.path])).toEqual([
      ["requirement", "Per-IP cap", "per-ip-cap-capability"],
    ]);
  });

  test("a pull request merged on the forge is read again by the forge items", async () => {
    const w = await world();
    startForgeItems(w.app);
    const id = await w.shipReady();
    const { number, headSha } = await w.publish(id);
    const items = w.app.resolve(ForgeItemsToken);
    const pull = { kind: "pull-request", number } as const;
    const storedState = async () => {
      const [found] = await items.lookup(w.projectId, [pull]);
      return found?.status === "known" ? found.item.state : found?.status;
    };
    await items.load(w.projectId, [pull], "now");
    expect(await storedState()).toBe("open");
    const merge = { expectedHeadSha: headSha, title: "merged by hand", message: "m" };
    must(await w.forge.squashMerge(REPO, number, merge));
    const reread = Promise.withResolvers<void>();
    w.bus.subscribe("forge-item.changed", ({ payload }) => {
      if (payload.number === number) reread.resolve();
    });

    await w.shipping.sync();
    await reread.promise;

    expect(await storedState()).toBe("merged");
  });
});

describe("shipping watcher in the wired app", () => {
  test("Watcher stops on dispose", async () => {
    const scheduler = new ManualScheduler();
    const { ts, app } = await setup({ scheduler });
    await using _ts = ts;
    const scheduled = Promise.withResolvers<void>();
    const schedule = scheduler.schedule.bind(scheduler);
    scheduler.schedule = (callback, delayMs) => {
      scheduled.resolve();
      return schedule(callback, delayMs);
    };
    startShipping(app);
    await scheduled.promise;
    expect(scheduler.pending()).toBe(1);
    const pendingAtClose: number[] = [];
    const destroy = ts.db.destroy.bind(ts.db);
    ts.db.destroy = async () => {
      pendingAtClose.push(scheduler.pending());
      await destroy();
    };
    await app.dispose();
    expect(pendingAtClose[0]).toBe(0);
  });

  test("an approval given while the application was stopped is published at start", async () => {
    const w = await world({ started: false });
    const id = await w.shipReady();
    await w.approveShipGate(id);
    expect(await w.shipmentOf(id)).toBeUndefined();
    const open = w.reached(id, "open");
    startShipping(w.app);
    expect((await open).stage).toBe("open");
  });

  test("disposal waits for a running publish and stores its pull request", async () => {
    const logger = recordingLogger();
    const w = await world({ logger });
    const id = await w.shipReady();
    const asked = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<void>();
    const create = w.forge.createPullRequest.bind(w.forge);
    w.forge.createPullRequest = async (repo, pr) => {
      asked.resolve();
      await answer.promise;
      return create(repo, pr);
    };
    await w.approveShipGate(id);
    await asked.promise;
    const changed = () => w.bus.published.filter((e) => e.type === "shipment.changed").length;
    expect(changed()).toBe(1);
    let closed = false;
    const disposed = w.dispose().then(() => {
      closed = true;
      return undefined;
    });
    current = undefined;
    // Enough turns for a disposal that does not wait to be over.
    for (let turn = 0; turn < 50; turn++) await new Promise((resolve) => setImmediate(resolve));
    expect(closed).toBe(false);
    answer.resolve();
    await disposed;
    expect(changed()).toBe(2);
    expect(logger.entries.filter((e) => e.level === "error")).toEqual([]);
  });

  test("a publish that is pushing at disposal still opens its pull request", async () => {
    const logger = recordingLogger();
    const w = await world({ logger });
    const id = await w.shipReady();
    const pushing = Promise.withResolvers<void>();
    const go = Promise.withResolvers<void>();
    const push = w.git.push.bind(w.git);
    w.git.push = async (dir, opts) => {
      pushing.resolve();
      await go.promise;
      return push(dir, opts);
    };
    await w.approveShipGate(id);
    await pushing.promise;
    const disposed = w.dispose();
    current = undefined;
    go.resolve();
    await disposed;
    const listed = must(await w.forge.listOpenItems(REPO));
    expect(listed.filter((i) => i.kind === "pull-request")).toHaveLength(1);
    expect(logger.entries.filter((e) => e.level === "error")).toEqual([]);
  });

  test("a publish that throws is logged by its kind and does not fail the answer", async () => {
    const logger = recordingLogger();
    const w = await world({ logger });
    const id = await w.shipReady();
    const asked = Promise.withResolvers<void>();
    w.shipping.publishApproved = async () => {
      asked.resolve();
      throw new TypeError("secret text");
    };
    const requestId = await w.approveShipGate(id);
    await asked.promise;
    await w.dispose();
    current = undefined;
    const errors = logger.entries.filter((e) => e.level === "error");
    expect(errors).toEqual([
      {
        level: "error",
        message: "publishing an answered gate failed",
        fields: { requestId, error: "TypeError" },
      },
    ]);
  });
});

describe("shipping in the dev fixture", () => {
  test("seeded merges and abandons leave no failed effect and make no network call", async () => {
    const dir = await mkdtemp(join(tmpdir(), "livespec-shipping-fixture-"));
    const network = spyOn(globalThis, "fetch");
    const { attention: _attention, ...adapters } = devFixtureAdapters({
      LIVESPEC_DATA_DIR: dir,
      LIVESPEC_DEV_FIXTURE: "1",
    });
    const { forge, forgeFactories, git, clock, environment, modelRegistry, ...ui } = adapters;
    if (!forge || !forgeFactories || !git || !clock || !environment || !modelRegistry) {
      throw new Error("the fixture is off");
    }
    const app = await composeApp(
      testAppConfig({ dataDir: dir, storage: { databasePath: join(dir, "livespec.db") } }),
      {
        input: { argv: [], env: {}, platform: process.platform, home: "/home/u" },
        home: "/home/u",
        env: {},
        keychain: new InMemoryKeychain(),
        ui,
        forge,
        forgeFactories,
        git,
        clock,
        environment,
        modelRegistry,
      },
    );
    current = {
      async dispose() {
        network.mockRestore();
        resetAppScopeForTest();
        await app.dispose();
        // Materialised skills are read-only; make them removable.
        await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
        await rm(dir, { recursive: true, force: true });
      },
    };
    setDevComposer(async () => app);
    const { projectId } = await seedBoardScenario(boardSeedPorts(app, fixtureHandles()), {
      scenario: "closed",
    });
    await app.resolve(ShippingToken).sync();
    await app.resolve(EffectDispatcherToken).wake();
    const changes = await app.resolve(ChangesToken).listChanges(projectId);
    expect(changes.map((c) => c.status.status).toSorted()).toEqual(["abandoned", "done"]);
    const effects = await app
      .resolve(StoreToken)
      .selectFrom("store_effects")
      .select(["kind", "state"])
      .where("kind", "like", "shipping.%")
      .execute();
    expect(effects).toEqual([{ kind: "shipping.release", state: "done" }]);
    expect(await app.resolve(ShippingToken).shipments(projectId)).toEqual([]);
    expect(network).not.toHaveBeenCalled();
  });
});
