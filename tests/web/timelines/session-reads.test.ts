import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok, type SessionId } from "@livespec/contracts";
import type { Input } from "@livespec/inputs";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "@livespec/orchestrator/testing";
import { createBed, type Bed } from "@livespec/session-pool/testing";
import { must } from "../../../packages/changes/tests/server/test-support.ts";
import { openIdle, scoutRequest } from "../../../packages/session-pool/tests/testing/support.ts";
import {
  createSessionReads,
  type SessionReadsDeps,
} from "../../../apps/web/src/lib/features/timelines/server/session-reads.ts";
import { inputOf } from "./service-support.ts";
import { at, shapingOf } from "./support.ts";

let bed: Bed | undefined;
let orch: OrchestratorTestbed | undefined;
afterEach(async () => {
  await bed?.pool.dispose();
  await bed?.dispose();
  await orch?.dispose();
  bed = orch = undefined;
});

const codeOf = (r: { ok: true } | { ok: false; error: { code: string } }): string =>
  r.ok ? "ok" : r.error.code;

const readsOf = (b: Bed, over: Partial<SessionReadsDeps> = {}) =>
  createSessionReads({
    pool: b.pool,
    inputs: b.queue,
    shapings: { get: async () => err(domainError("shaping-not-found", "no")) },
    orchestrator: { listMessages: async () => err(domainError("invalid-cursor", "no")) },
    ...over,
  });

/** An idle session on the real pool; from then on every call of the agent port is recorded. */
async function idleSession() {
  bed = await createBed({ sqlite: true });
  const b = bed;
  const id = await openIdle(b, scoutRequest());
  const portCalls: string[] = [];
  for (const name of ["deliver", "setEffort", "interrupt", "close", "state", "resume"] as const) {
    const original = b.port[name];
    Object.assign(b.port, {
      [name]: (...args: readonly unknown[]): unknown => {
        portCalls.push(name);
        return Reflect.apply(original, b.port, args);
      },
    });
  }
  return { bed: b, id, portCalls };
}

const addMessages = async (b: Bed, id: SessionId, count: number): Promise<void> => {
  for (let i = 0; i < count; i += 1) {
    const seq = ((await b.repo.lastActivity(id))?.seq ?? 0) + 1;
    await b.repo.appendActivity(id, { seq, kind: "message", text: `m${seq}`, at: at(seq) });
  }
};

describe("activity", () => {
  test("Older activity loads on request", async () => {
    const s = await idleSession();
    await addMessages(s.bed, s.id, 120);
    const reads = readsOf(s.bed);
    const newest = must(await reads.activity(s.id));
    expect([newest.rows[0]?.seq, newest.rows.at(-1)?.seq]).toEqual([71, 120]);
    expect(newest).toMatchObject({ hasOlder: true, version: 120 });
    expect(newest.rows[0]).toEqual({
      seq: 71,
      kind: "message",
      text: "m71",
      at: at(71).toISOString(),
    });
    const older = must(await reads.activity(s.id, 71));
    expect([older.rows[0]?.seq, older.rows.at(-1)?.seq, older.hasOlder]).toEqual([21, 70, true]);
    const oldest = must(await reads.activity(s.id, 21));
    expect([oldest.rows[0]?.seq, oldest.rows.length, oldest.hasOlder]).toEqual([1, 20, false]);
    expect(s.portCalls).toEqual([]);
  });

  test("exactly one page has no older rows", async () => {
    const s = await idleSession();
    await addMessages(s.bed, s.id, 50);
    const page = must(await readsOf(s.bed).activity(s.id));
    expect([page.rows.length, page.hasOlder]).toEqual([50, false]);
  });

  test("Diff of an edited file", async () => {
    const s = await idleSession();
    const summary = {
      files: [{ path: "src/a.ts", added: 1, removed: 1 }],
      omittedDiffs: 2,
      outputBytes: 4,
      cut: true,
    };
    await s.bed.repo.appendActivity(
      s.id,
      { seq: 1, kind: "tool-call", text: "Edit completed", at: at(1), summary },
      {
        diffs: [{ path: "src/a.ts", oldText: "one\ntwo\n", newText: "one\n2\n", cut: true }],
        omittedDiffs: 2,
        output: { text: "done", cut: false },
      },
    );
    await s.bed.repo.appendActivity(s.id, { seq: 2, kind: "message", text: "hi", at: at(2) });
    const reads = readsOf(s.bed);
    expect(must(await reads.activity(s.id)).rows.map((r) => r.summary)).toEqual([
      summary,
      undefined,
    ]);
    expect(must(await reads.activityDetail(s.id, 1))).toEqual({
      files: [
        {
          path: "src/a.ts",
          cut: true,
          lines: [
            { kind: "same", text: "one" },
            { kind: "removed", text: "two" },
            { kind: "added", text: "2" },
          ],
        },
      ],
      omittedDiffs: 2,
      output: { text: "done", cut: false },
    });
    expect(codeOf(await reads.activityDetail(s.id, 2))).toBe("not-found");
    expect(codeOf(await reads.activityDetail(s.id, 99))).toBe("not-found");
    expect(s.portCalls).toEqual([]);
  });

  test("unknown and malformed sessions are not found", async () => {
    bed = await createBed();
    const reads = readsOf(bed);
    for (const id of ["nope", "", "not an id"]) {
      expect(codeOf(await reads.activity(id))).toBe("not-found");
      expect(codeOf(await reads.activityDetail(id, 1))).toBe("not-found");
      expect(codeOf(await reads.inputs(id))).toBe("not-found");
    }
  });
});

test("Input states", async () => {
  const s = await idleSession();
  const inputs: readonly Input[] = [
    inputOf(s.id, "a", "\n  Define the change  \nwith care"),
    { ...inputOf(s.id, "b", "Cap it"), state: "acknowledged", ackLine: "On it", position: 2 },
    { ...inputOf(s.id, "c", "Later"), state: "queued", position: 3 },
  ];
  const listed = must(await readsOf(s.bed, { inputs: { list: async () => inputs } }).inputs(s.id));
  expect(listed.map((i) => [i.firstLine, i.state, i.ackLine])).toEqual([
    ["Define the change", "read", undefined],
    ["Cap it", "acknowledged", "On it"],
    ["Later", "queued", undefined],
  ]);
  expect(listed[0]).toMatchObject({
    class: "instruction",
    text: "\n  Define the change  \nwith care",
    at: at(1).toISOString(),
  });
  expect(s.portCalls).toEqual([]);
});

describe("thread", () => {
  async function shapingThread(messages: number) {
    bed = await createBed();
    orch = await setupOrchestrator();
    const o = orch;
    const source = { kind: "message", messageId: "msg-1", version: "1" } as const;
    const shaping = must(
      await o.shapings.open({ projectId: P1, title: "Rate limits", sources: [source], key: "sh" }),
    );
    const thread = { kind: "shaping", id: shaping.id } as const;
    for (let i = 1; i <= messages; i += 1) {
      const post = { projectId: P1, text: `t${i}`, key: `k${i}`, thread };
      must(await o.service.postOrchestratorMessage(post));
      must(await o.service.postOrchestratorMessage({ projectId: P1, text: `o${i}`, key: `o${i}` }));
    }
    const reads = readsOf(bed, {
      shapings: {
        get: async (id) =>
          id === shaping.id
            ? ok(shapingOf({ id, projectId: P1 }))
            : err(domainError("shaping-not-found", "no")),
      },
      orchestrator: o.service,
    });
    return { reads, id: shaping.id, orch: o, thread };
  }

  test("Thread is read in the dialog", async () => {
    const { reads, id, orch: o, thread } = await shapingThread(1);
    must(await o.service.postUserMessage({ projectId: P1, text: "mine", key: "u", thread }));
    const page = must(await reads.thread(id));
    expect(page.messages.map((m) => [m.author, m.text])).toEqual([
      ["orchestrator", "t1"],
      ["you", "mine"],
    ]);
    expect(page.next).toBeUndefined();
  });

  test("pages back with a cursor, oldest first", async () => {
    const { reads, id } = await shapingThread(31);
    const newest = must(await reads.thread(id));
    expect([
      newest.messages.length,
      newest.messages[0]?.text,
      newest.messages.at(-1)?.text,
    ]).toEqual([30, "t2", "t31"]);
    const older = must(await reads.thread(id, newest.next));
    expect(older.messages.map((m) => m.text)).toEqual(["t1"]);
    expect(older.next).toBeUndefined();
  });

  test("an unknown Shaping and a bad cursor are refused", async () => {
    const { reads, id } = await shapingThread(0);
    expect(codeOf(await reads.thread(idOf("shaping", "nope")))).toBe("not-found");
    expect(codeOf(await reads.thread("not an id"))).toBe("not-found");
    expect(codeOf(await reads.thread(id, "garbage"))).toBe("invalid-cursor");
  });
});
