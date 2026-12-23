import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import type { EffectToRun } from "@livespec/store";
import { orchestratorEffectHandlers } from "../../src/server/issue-label.ts";
import { P1, P2, setupOrchestrator, type OrchestratorTestbed } from "../testing/testbed.ts";

let current: OrchestratorTestbed | undefined;
afterEach(() => current?.dispose());

const REPO = { host: "github.com", owner: "acme", name: "shop" };
const LABEL = "livespec:name-c1";
const TITLE = "Secret per-IP cap";

const effect = (payload: unknown): EffectToRun => ({
  id: 1,
  kind: "routing.issue-link",
  idempotencyKey: "routing:p1:msg-1:1:c1:12",
  payload,
});

/** A started change `c1`, issue 12 on the forge and the handler over the testbed. */
async function setup() {
  const s = (current = await setupOrchestrator());
  const c1 = s.changes.add({ id: "c1", projectId: P1, stage: "started" });
  s.forge.seedItem(REPO, { number: 12, kind: "issue", title: TITLE, state: "open" });
  const handler = orchestratorEffectHandlers(s.deps)["routing.issue-link"];
  const attach = async (messageId: string, changeId: ChangeId = c1) => {
    const stored = await s.routing.record({
      projectId: P1,
      messageId,
      routing: { decision: "attach", changeId, issues: [12] },
      reason: "explicit reference",
      evidence: ["x"],
    });
    expect(stored.ok).toBe(true);
  };
  const reply = async (messageId: string) => {
    const stored = await s.routing.redirect(P1, messageId, { decision: "reply", issues: [12] });
    expect(stored.ok).toBe(true);
  };
  const run = (changeId: ChangeId = c1, projectId = P1) =>
    handler(effect({ projectId, changeId, issue: 12 }));
  const issue = async () => {
    const read = await s.forge.getIssue(REPO, 12);
    if (!read.ok) throw new Error(read.error.code);
    return read.value;
  };
  const labels = async () => (await issue()).labels;
  const ours = () => s.labels.has({ projectId: P1, issue: 12, label: LABEL });
  return { ...s, c1, handler, attach, reply, run, issue, labels, ours };
}

describe("issue label of a linked change", () => {
  test("Attach labels the issue", async () => {
    const s = await setup();
    await s.attach("msg-1");
    await s.run();
    expect(await s.labels()).toEqual([LABEL]);
    expect((await s.issue()).comments).toEqual([]);
    expect(await s.ours()).toBe(true);
  });

  test("Redirect removes the label", async () => {
    const s = await setup();
    await s.attach("msg-1");
    await s.run();
    await s.reply("msg-1");
    await s.run();
    expect(await s.labels()).toEqual([]);
    expect(await s.ours()).toBe(false);
  });

  test("Another link keeps the label", async () => {
    const s = await setup();
    await s.attach("msg-1");
    await s.attach("msg-2");
    await s.run();
    await s.reply("msg-1");
    await s.run();
    expect(await s.labels()).toEqual([LABEL]);
  });

  test("Approved Shaping keeps the label", async () => {
    const s = await setup();
    await s.attach("msg-1");
    await s.run();
    s.covered.set(s.c1, [12]);
    await s.reply("msg-1");
    await s.run();
    expect(await s.labels()).toEqual([LABEL]);
  });

  test("Late effects end in the last state", async () => {
    const s = await setup();
    await s.attach("msg-1");
    s.forge.failNext("getIssue", "unavailable");
    await expect(s.run()).rejects.toThrow("getIssue failed: unavailable");
    await s.reply("msg-1");
    await s.run();
    await s.run();
    expect(await s.labels()).toEqual([]);
  });
});

describe("limits of the issue label", () => {
  test("Closed change is left alone", async () => {
    const s = await setup();
    await s.attach("msg-1");
    await s.run();
    await s.reply("msg-1");
    s.changes.add({ id: "c1", projectId: P1, stage: "closed" });
    await s.run();
    expect(await s.labels()).toEqual([LABEL]);
    expect(await s.ours()).toBe(true);
  });

  test("an unknown change is left alone", async () => {
    const s = await setup();
    await s.attach("msg-1", idOf("change", "gone"));
    await s.run(idOf("change", "gone"));
    await s.run(s.c1, P2);
    expect(await s.labels()).toEqual([]);
    expect(s.forge.resolutions).toBe(0);
  });

  test("Label that was there before stays", async () => {
    const s = await setup();
    await s.forge.ensureLabel(REPO, { name: LABEL, color: "000000" });
    await s.forge.addLabels(REPO, 12, [LABEL]);
    await s.attach("msg-1");
    await s.run();
    expect(await s.ours()).toBe(false);
    await s.reply("msg-1");
    await s.run();
    expect(await s.labels()).toEqual([LABEL]);
  });

  test("Stop after the label was written", async () => {
    const s = await setup();
    await s.attach("msg-1");
    await s.run();
    await s.run();
    await s.reply("msg-1");
    await s.run();
    expect(await s.labels()).toEqual([]);
  });

  test("a stop between the row and the label is repaired by the retry", async () => {
    const s = await setup();
    await s.attach("msg-1");
    s.forge.failNext("addLabels", "unavailable");
    await expect(s.run()).rejects.toThrow("addLabels failed: unavailable");
    expect(await s.ours()).toBe(true);
    await s.run();
    expect(await s.labels()).toEqual([LABEL]);
  });

  test("Unavailable forge does not undo the attach", async () => {
    const s = await setup();
    await s.attach("msg-1");
    s.forge.refuse("unavailable");
    await expect(s.run()).rejects.toThrow("forProject failed: unavailable");
    const stored = await s.routing.get(P1, "msg-1");
    expect(stored.ok && stored.value.current.decision).toBe("attach");
    expect((await s.routing.changeIssues(P1)).get(s.c1)).toEqual([12]);
  });

  test("a failed removal keeps the row for the retry", async () => {
    const s = await setup();
    await s.attach("msg-1");
    await s.run();
    await s.reply("msg-1");
    s.forge.failNext("removeLabel", "unavailable");
    await expect(s.run()).rejects.toThrow("removeLabel failed: unavailable");
    expect(await s.ours()).toBe(true);
  });

  test("a deleted issue counts as unlabelled when removing", async () => {
    const s = await setup();
    const gone = { projectId: P1, issue: 99, label: LABEL };
    await s.deps.labels.add(gone);
    await s.handler(effect({ projectId: P1, changeId: s.c1, issue: 99 }));
    expect(await s.deps.labels.has(gone)).toBe(false);
  });

  test("a malformed payload fails the effect", async () => {
    const s = await setup();
    await expect(s.handler(effect({ projectId: P1, issue: 12 }))).rejects.toThrow(
      "malformed payload for routing.issue-link",
    );
  });
});

describe("issue label errors", () => {
  test("a failed label write throws the code only", async () => {
    const s = await setup();
    await s.attach("msg-1");
    s.forge.failNext("ensureLabel", "unauthorized");
    const failure: unknown = await s.run().catch((error: unknown) => error);
    expect(failure).toEqual(new Error("ensureLabel failed: unauthorized"));
  });
});
