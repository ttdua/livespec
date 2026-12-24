import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { domainError, err, idOf } from "@livespec/contracts";
import { sqliteShipmentRepositories } from "../../src/store/index.ts";
import { shipmentIn } from "../testing/builders.ts";
import {
  CAP,
  GREEN,
  OTHER,
  P1,
  REPO,
  gateId,
  must,
  setupShipping,
  type Harness,
} from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
});
afterEach(() => h.dispose());

const reasons = async (id = CAP) => (await h.service.signals(P1)).get(id);
const waits = (detail: string) => ({ code: "external-wait", detail }) as const;

test("Pull request without checks", async () => {
  await h.approve(1);
  expect(await reasons()).toEqual([waits("CI running on PR #1")]);
  h.clock.advance(300_000);
  expect(await reasons()).toEqual([waits("PR #1 has no checks")]);
});

test("Problem shown", async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  h.git.failNext("updateMain", "not-fast-forward");
  must(await h.merge());
  expect(await reasons()).toEqual([
    waits("Recording the merge of PR #1"),
    {
      code: "system-problem",
      detail: "the main clone could not be fast-forwarded (not-fast-forward)",
    },
  ]);
});

test("Approval waiting for a merge", async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  const unavailable = async () => err(domainError("unavailable", "no answer"));
  h.shipForge.intercept("squashMerge", unavailable);
  h.shipForge.intercept("getPullRequest", (run) => run());
  h.shipForge.intercept("getPullRequest", unavailable);
  await h.merge();
  await h.approve(2);
  expect(await h.shipment()).toMatchObject({
    stage: "merging",
    requestId: gateId(2),
    approvalWaiting: true,
  });
  expect(await reasons()).toEqual([waits("Merging PR #1")]);
});

test("an outdated approval asks for a new gate, also when the head was only unreadable", async () => {
  h.git.failNext("head", "git-failed");
  await h.approve(1);
  await h.service.sync();
  expect((await reasons())?.at(-1)).toEqual({
    code: "system-problem",
    detail:
      "the Ship gate approval does not cover the head of the change branch, a new Ship gate is needed",
  });
});

test("Returned change", async () => {
  await h.approve(1);
  await h.returnTo("build");
  expect(await h.service.signals(P1)).toEqual(new Map());
});

test("Merged while the change is in build", async () => {
  await h.approve(1);
  await h.returnTo("build");
  h.forge.mergeOnForge(REPO, 1);
  await h.service.sync();
  expect((await reasons())?.map((r) => r.code)).toEqual(["system-problem"]);
});

test("changes without a shipment, merged ones and unknown ones have no reason", async () => {
  h.addChange(OTHER, "other", "Other", "o1");
  await h.approve(1);
  h.setChecks(GREEN);
  must(await h.merge());
  const gone = idOf("change", "chg-gone");
  await h.repo().insert({ ...shipmentIn.open(), projectId: P1, changeId: gone });
  expect(await h.service.signals(P1)).toEqual(new Map());
});

test("the reads do not grow with the shipments and make no forge call", async () => {
  let reads = 0;
  const c = await setupShipping({
    repos: (db) => {
      const repo = sqliteShipmentRepositories(db);
      const byProject: typeof repo.byProject = (p) => {
        reads += 1;
        return repo.byProject(p);
      };
      return { ...repo, byProject };
    },
  });
  try {
    for (let n = 0; n < 20; n++) {
      const id = idOf("change", `c${n}`);
      c.addChange(id, `c${n}`, "s", "h");
      await c.repo().insert({ ...shipmentIn.open(), projectId: P1, changeId: id });
    }
    const ofProject = spyOn(c.changes, "ofProject");
    const get = spyOn(c.changes, "get");
    expect((await c.service.signals(P1)).size).toBe(20);
    expect([reads, ofProject.mock.calls.length, get.mock.calls.length]).toEqual([1, 1, 0]);
    expect(c.shipForge.calls).toEqual([]);
    expect(c.tracer.spans.at(-1)).toEqual({
      name: "shipping.signals",
      attributes: { "project.id": P1 },
    });
  } finally {
    await c.dispose();
  }
});
