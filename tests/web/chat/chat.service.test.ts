import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok, type ProjectId } from "@livespec/contracts";
import { InMemoryForge, ManualClock, noopLogger } from "@livespec/contracts/fakes";
import type { RequestRow } from "@livespec/requests";
import { P1, setupOrchestrator, type OrchestratorTestbed } from "@livespec/orchestrator/testing";
import {
  create,
  moveTo,
  setupChanges,
  started,
  type Harness as ChangesHarness,
} from "../../../packages/changes/tests/server/test-support.ts";
import {
  open as openShaping,
  setupShapings,
  type Harness as ShapingsHarness,
} from "../../../packages/shapings/tests/server/test-support.ts";
import {
  createChatService,
  PAGE_SIZE,
} from "../../../apps/web/src/lib/features/chat/server/chat.service.ts";

const repo = { host: "github.com", owner: "o", name: "r" };

let orch: OrchestratorTestbed | undefined;
let ch: ChangesHarness | undefined;
let sh: ShapingsHarness | undefined;
afterEach(async () => {
  await orch?.dispose();
  await ch?.dispose();
  await sh?.dispose();
  orch = ch = sh = undefined;
});

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

function waitingRow(id: string, changeId: string): RequestRow {
  // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- test fixture: only the fields the chat reads
  return {
    id: idOf("request", id),
    kind: "question",
    subject: { kind: "change", changeId: idOf("change", changeId) },
    ask: `ask ${id}`,
    whyNow: `why ${id}`,
  } as unknown as RequestRow;
}

/** A forge that holds items but whose item reads fail. */
class ReadFailingForge extends InMemoryForge {
  constructor(from: InMemoryForge) {
    super({ marker: "m", clock: new ManualClock(new Date(0)) });
    Object.assign(this, from);
  }
  override async listOpenItems() {
    return err(domainError("unavailable", "read failed"));
  }
  override async searchItems() {
    return err(domainError("unavailable", "read failed"));
  }
}

async function setup(opts: { forge?: "down" | "up" | "failing"; waiting?: RequestRow[] } = {}) {
  orch = await setupOrchestrator();
  ch = await setupChanges();
  sh = await setupShapings();
  const forge = new InMemoryForge({ marker: "m", clock: new ManualClock(new Date(0)) });
  forge.addRepository({ repo, defaultBranch: "main", private: false });
  forge.seedItem(repo, { number: 12, kind: "issue", title: "Rate limit bug", state: "open" });
  forge.seedItem(repo, { number: 30, kind: "pull-request", title: "Add header", state: "open" });
  forge.seedItem(repo, { number: 120, kind: "issue", title: "Old", state: "closed" });
  const calls = {
    listMessages: 0,
    listWaiting: 0,
    listChanges: 0,
    listShapings: 0,
    search: 0,
    forgeFor: 0,
    lastLimit: undefined as number | undefined,
  };
  const service = createChatService({
    orchestrator: {
      listMessages: (p, o) => {
        calls.listMessages += 1;
        calls.lastLimit = o?.limit;
        return orch!.service.listMessages(p, o);
      },
      postUserMessage: (i) => orch!.service.postUserMessage(i),
      redirectMessage: (p, m, t) => orch!.service.redirectMessage(p, m, t),
      answerQuestion: (p, q, c) => orch!.service.answerQuestion(p, q, c),
    },
    requests: {
      listWaiting: async () => {
        calls.listWaiting += 1;
        return opts.waiting ?? [];
      },
    },
    changes: {
      listChanges: (p) => {
        calls.listChanges += 1;
        return ch!.service.listChanges(p);
      },
    },
    shapings: {
      listShapings: (p) => {
        calls.listShapings += 1;
        return sh!.service.listShapings(p);
      },
    },
    search: {
      search: async () => {
        calls.search += 1;
        return [];
      },
    },
    forge: {
      forProject: async () => {
        calls.forgeFor += 1;
        return opts.forge === "down"
          ? err(domainError("unavailable", "down"))
          : ok({
              forge: opts.forge === "failing" ? new ReadFailingForge(forge) : forge,
              repo,
            });
      },
    },
    logger: noopLogger,
  });
  return { service, calls, orch, ch, sh };
}
const project = (): ProjectId => P1;

describe("messages", () => {
  test("uses limit 30 and makes one listMessages", async () => {
    const { service, calls, orch: o } = await setup();
    for (let i = 1; i <= 35; i += 1) {
      must(await o.service.postUserMessage({ projectId: P1, text: `m${i}`, key: `k${i}` }));
    }
    const page = must(await service.messages(project()));
    expect(page.entries).toHaveLength(PAGE_SIZE);
    expect(calls.lastLimit).toBe(30);
    expect(calls.listMessages).toBe(1);
    expect(page.next).toBeDefined();
    const older = must(await service.messages(project(), { cursor: page.next! }));
    expect(older.entries).toHaveLength(5);
    expect(older.next).toBeUndefined();
  });

  test("Newer messages from a position", async () => {
    const { service, orch: o } = await setup();
    for (let i = 1; i <= 70; i += 1) {
      must(await o.service.postUserMessage({ projectId: P1, text: `m${i}`, key: `k${i}` }));
    }
    const first = must(await service.messages(project()));
    const second = must(await service.messages(project(), { cursor: first.next! }));
    expect(second.previous).toBe(first.next);
    const third = must(
      await service.messages(project(), { cursor: second.previous!, direction: "newer" }),
    );
    expect(third.entries).toHaveLength(PAGE_SIZE);
    expect(third.entries).toEqual(first.entries);
    expect(third.next).toBe(first.next);
    expect(third.previous).toBeUndefined();
  });

  test("newestId is the last posted message, and null for an empty chat", async () => {
    const { service, calls, orch: o } = await setup();
    expect(await service.newestId(project())).toBeNull();
    must(await o.service.postUserMessage({ projectId: P1, text: "m1", key: "k1" }));
    const last = must(await o.service.postUserMessage({ projectId: P1, text: "m2", key: "k2" }));
    calls.listMessages = 0;
    expect(await service.newestId(project())).toBe(last.id);
    expect(calls.listMessages).toBe(1);
    expect(calls.lastLimit).toBe(1);
  });

  test("routing and redirects reach the entry", async () => {
    const { service, orch: o } = await setup();
    const m = must(await o.service.postUserMessage({ projectId: P1, text: "hi", key: "k" }));
    expect(must(await service.messages(project())).entries[0]?.routing).toBeUndefined();
    must(
      await o.routing.record({
        projectId: P1,
        messageId: m.id,
        routing: { decision: "command" },
        reason: "r",
        evidence: ["hi"],
      }),
    );
    must(await service.redirect(project(), m.id, { decision: "reply" }));
    const [entry] = must(await service.messages(project())).entries;
    expect(entry?.routing?.current.decision).toBe("reply");
    expect(entry?.routing?.history.map((r) => r.decision)).toEqual(["command"]);
  });

  test("a bad cursor is invalid-cursor", async () => {
    const { service } = await setup();
    const r = await service.messages(project(), { cursor: "garbage" });
    expect(r.ok ? "ok" : r.error.code).toBe("invalid-cursor");
  });
});

describe("related", () => {
  for (const count of [1, 20]) {
    test(`${count} change(s) make one call per service`, async () => {
      const { service, calls, ch: c } = await setup();
      for (let i = 0; i < count; i += 1) await create(c, `change-${i}`);
      const view = await service.related(project());
      expect(Object.keys(view.changes)).toHaveLength(count);
      expect(calls).toMatchObject({ listWaiting: 1, listChanges: 1, listShapings: 1 });
    });
  }

  test("changes map includes closed changes; running excludes merged and not started", async () => {
    const { service, ch: c, sh: s } = await setup({ waiting: [] });
    const running = await started(c, "per-ip-cap");
    const merged = await started(c, "old-one");
    await moveTo(c, merged.id, "ship");
    c.gates.approve(merged.id, "ship", 1);
    must(await c.service.recordMerge(merged.id, "abc"));
    const idle = await create(c, "idle");
    await openShaping(s, { title: "Rate limits" });
    const view = await service.related(project());
    expect(view.changes[merged.id]).toMatchObject({ state: "merged", closed: true });
    expect(view.changes[idle.id]).toMatchObject({ state: "not started", closed: false });
    expect(view.running.map((r) => r.title)).toEqual(["per-ip-cap", "Rate limits"]);
    expect(view.changes[running.id]?.state).toStartWith("phase ");
  });

  test("waiting requests are listed and counted per change", async () => {
    const waiting: RequestRow[] = [];
    const { service, ch: c } = await setup({ waiting });
    const change = await started(c, "per-ip-cap");
    waiting.push(waitingRow("rq-1", change.id), waitingRow("rq-2", change.id));
    const view = await service.related(project());
    expect(view.waiting.map((w) => w.id)).toEqual(["rq-1", "rq-2"]);
    expect(view.waiting[0]).toEqual({
      id: "rq-1",
      ask: "ask rq-1",
      whyNow: "why rq-1",
      kind: "question",
    });
    expect(view.changes[change.id]?.waiting).toBe(2);
  });
});

describe("send", () => {
  test("passes the key: a retry stores one message", async () => {
    const { service, orch: o } = await setup();
    const a = must(await service.send(project(), { text: "hello", key: "k1" }));
    const b = must(await service.send(project(), { text: "hello", key: "k1" }));
    expect(b.message.id).toBe(a.message.id);
    expect(must(await o.service.listMessages(P1)).entries).toHaveLength(1);
  });

  test("a reply goes to the thread of its parent", async () => {
    const { service, orch: o } = await setup();
    const change = { id: o.changes.add({ id: "per-ip-cap", projectId: P1, stage: "started" }) };
    const parent = must(
      await orch!.service.postOrchestratorMessage({
        projectId: P1,
        text: "question",
        key: "o1",
        thread: { kind: "change", id: change.id },
      }),
    );
    const sent = must(
      await service.send(project(), { text: "use 429", key: "k2", replyTo: parent.id }),
    );
    expect(sent.message.replyTo).toBe(parent.id);
    expect(sent.message.thread).toEqual({ kind: "change", id: change.id });
  });

  test("refusals keep their code", async () => {
    const { service } = await setup();
    const r = await service.send(project(), { text: "  ", key: "k" });
    expect(r.ok ? "ok" : r.error.code).toBe("invalid-message");
    const bad = await service.send(project(), {
      text: "x",
      key: "k",
      thread: { kind: "change", id: "Not A Valid Id!" },
    });
    expect(bad.ok ? "ok" : bad.error.code).toBe("invalid-message");
  });
});

describe("redirect", () => {
  test("maps refusals to their code", async () => {
    const { service, orch: o } = await setup();
    const m = must(await o.service.postUserMessage({ projectId: P1, text: "hi", key: "k" }));
    const r = await service.redirect(project(), m.id, { decision: "reply" });
    expect(r.ok ? "ok" : r.error.code).toBe("routing-not-found");
  });
});

async function asked() {
  const { service, orch: o } = await setup();
  const m = must(await o.service.postUserMessage({ projectId: P1, text: "hi", key: "k" }));
  const question = must(
    await o.service.askClarification(P1, {
      messageId: m.id,
      question: "Where should this go?",
      choices: [{ decision: "reply" }, { decision: "shape", title: "Login limits" }],
    }),
  );
  return { service, message: m, question };
}

const entryOfId = async (service: Awaited<ReturnType<typeof asked>>["service"], id: string) =>
  must(await service.messages(project())).entries.find((e) => e.message.id === id);

describe("questions", () => {
  test("Waiting for a choice: the entries carry waiting and the open question", async () => {
    const { service, message, question } = await asked();
    expect((await entryOfId(service, message.id))?.waiting).toBe(true);
    expect((await entryOfId(service, question.id))?.question).toEqual({
      messageId: message.id,
      choices: [{ decision: "reply" }, { decision: "shape", title: "Login limits" }],
      open: true,
    });
  });

  test("Pick a new Shaping: a pick answers the current routing and marks the choice", async () => {
    const { service, message, question } = await asked();
    const picked = must(await service.answer(project(), question.id, 1));
    expect(picked.decision).toBe("shape");
    expect((await entryOfId(service, question.id))?.question).toMatchObject({
      open: false,
      chosen: 1,
    });
    expect((await entryOfId(service, message.id))?.waiting).toBeUndefined();
  });

  test("Unknown question is refused", async () => {
    const { service, message } = await asked();
    const refused = await service.answer(project(), message.id, 0);
    expect(refused.ok ? "ok" : refused.error.code).toBe("question-not-found");
  });
});

describe("searchForge", () => {
  test("digits filter the open items by number", async () => {
    const { service } = await setup();
    const r = await service.searchForge(project(), "1");
    expect(r.ok && r.items.map((i) => i.number)).toEqual([12]);
  });

  test("no text lists both kinds", async () => {
    const { service } = await setup();
    const r = await service.searchForge(project(), "");
    expect(r.ok && r.items.map((i) => [i.number, i.kind])).toEqual([
      [12, "issue"],
      [30, "pull-request"],
    ]);
  });

  test("text searches the forge, closed items included", async () => {
    const { service } = await setup();
    const r = await service.searchForge(project(), "Old");
    expect(r.ok && r.items.map((i) => i.number)).toEqual([120]);
  });

  test("search qualifiers in the text do not widen the scope", async () => {
    const { service } = await setup();
    const r = await service.searchForge(
      project(),
      "repo:other/x org:y user:z is:closed in:body Old",
    );
    expect(r.ok && r.items.map((i) => i.number)).toEqual([120]);
    const only = await service.searchForge(project(), "is:closed");
    expect(only.ok && only.items.map((i) => i.number)).toEqual([12, 30]);
  });

  test("searchForge unavailable", async () => {
    const { service } = await setup({ forge: "down" });
    expect(await service.searchForge(project(), "#")).toEqual({
      ok: false,
      reason: "not-connected",
    });
  });

  test("Forge read fails: a connected forge that errors is unavailable, not not-connected", async () => {
    const { service } = await setup({ forge: "failing" });
    expect(await service.searchForge(project(), "#")).toEqual({
      ok: false,
      reason: "unavailable",
    });
    expect(await service.searchForge(project(), "rate")).toEqual({
      ok: false,
      reason: "unavailable",
    });
  });
});

test("searchRefs makes one search", async () => {
  const { service, calls } = await setup();
  await service.searchRefs(project(), "def");
  expect(calls.search).toBe(1);
});
