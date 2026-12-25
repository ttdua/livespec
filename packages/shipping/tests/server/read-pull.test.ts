import { afterEach, beforeEach, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { SelectQueryNode, type KyselyPlugin } from "kysely";
import { sqliteShipmentRepositories } from "../../src/store/index.ts";
import { shipmentIn } from "../testing/builders.ts";
import { CAP, GREEN, P1, REPO, pullIn, setupShipping, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
});
afterEach(() => h.dispose());

const POLL = 300_000;
const syncLater = async () => {
  h.clock.advance(POLL);
  await h.service.sync();
};
const checkEvents = () => h.bus.published.filter((e) => e.type === "pull-request.checks-changed");

test("Check result is stored and published once", async () => {
  await h.approve(1);
  h.setChecks([{ name: "ci-ok", state: "pending" }]);
  await syncLater();
  const seen = checkEvents().length;
  h.setChecks([{ name: "ci-ok", state: "success" }]);
  await syncLater();
  await syncLater();
  expect(pullIn(await h.shipment()).checks).toEqual([{ name: "ci-ok", state: "success" }]);
  expect(
    checkEvents()
      .slice(seen)
      .map((e) => e.payload),
  ).toEqual([{ changeId: CAP, number: 1, state: "success" }] as never);
});

test("Failed read keeps the state", async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  await syncLater();
  const before = await h.shipment();
  const published = h.bus.published.length;
  h.forge.failNext("getPullRequest", "rate-limited");
  await syncLater();
  expect(await h.shipment()).toEqual(before);
  expect(h.bus.published).toHaveLength(published);
  expect(h.logger.logs.filter((l) => l.level === "warn").map((l) => l.fields)).toEqual([
    { changeId: CAP, code: "rate-limited" },
  ]);
});

test("a failed read of the checks keeps the state", async () => {
  await h.approve(1);
  const before = await h.shipment();
  h.setChecks(GREEN);
  h.forge.failNext("getChecks", "unavailable");
  await syncLater();
  expect(await h.shipment()).toEqual(before);
});

test("a pull request closed on the forge is stored and published", async () => {
  await h.approve(1);
  await h.forge.closePullRequest(REPO, 1);
  await syncLater();
  expect(await h.shipment()).toMatchObject({ stage: "open", pull: { state: "closed" } });
  expect(checkEvents()).toHaveLength(1);
});

test("a moved head starts the push time again", async () => {
  await h.approve(1);
  h.forge.setBranchHead(REPO, "livespec/per-ip-cap", "pushed-by-hand");
  await syncLater();
  expect(pullIn(await h.shipment())).toMatchObject({
    headSha: "pushed-by-hand",
    pushedAt: h.clock.now(),
  });
});

test("a merged pull request without its merge commit is a failed read", async () => {
  await h.approve(1);
  const before = await h.shipment();
  h.shipForge.intercept("getPullRequest", async () => {
    const pr = await h.pullRequest();
    return { ok: true, value: { ...pr, state: "merged" } };
  });
  await syncLater();
  expect(await h.shipment()).toEqual(before);
  expect(h.logger.logs.at(-1)?.fields).toEqual({ changeId: CAP, code: "merge-commit-unknown" });
});

test("a publishing shipment with a pull request is read too", async () => {
  await h.approve(1);
  h.git.commit(CAP, "c2");
  h.git.failNext("exportAndPush", "push-rejected");
  await h.approve(2);
  await h.returnTo("build");
  h.setChecks(GREEN);
  await syncLater();
  expect(await h.shipment()).toMatchObject({ stage: "publishing", pull: { checks: GREEN } });
});

test("an abandon during the read is kept", async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  h.shipForge.intercept("getChecks", async (run) => {
    await h.abandon();
    return run();
  });
  await syncLater();
  expect((await h.shipment())?.stage).toBe("abandoned");
});

test("One query for a project", async () => {
  let queries = 0;
  const counting: KyselyPlugin = {
    transformQuery: ({ node }) => {
      if (SelectQueryNode.is(node)) queries += 1;
      return node;
    },
    transformResult: async ({ result }) => result,
  };
  const c = await setupShipping({
    repos: (db) => sqliteShipmentRepositories(db.withPlugin(counting)),
  });
  try {
    const add = (n: number) =>
      c.repo().insert({ ...shipmentIn.open(), projectId: P1, changeId: idOf("change", `c${n}`) });
    await add(1);
    expect(await c.service.shipments(P1)).toHaveLength(1);
    expect(queries).toBe(1);
    for (let n = 2; n <= 20; n++) await add(n);
    expect(await c.service.shipments(P1)).toHaveLength(20);
    expect(queries).toBe(2);
    expect(c.shipForge.calls).toEqual([]);
  } finally {
    await c.dispose();
  }
});
