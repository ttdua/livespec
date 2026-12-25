import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ForgePort, type Logger } from "@livespec/contracts";
import { InMemoryEventBus, noopLogger, type InMemoryForge } from "@livespec/contracts/fakes";
import { orchestratorMigrations } from "@livespec/orchestrator/server";
import type { ForgeItemRef } from "@livespec/references";
import { createTestStore } from "@livespec/store/testing";
import { openStore } from "@livespec/store";
import {
  ChangesToken,
  ForgeItemsToken,
  OrchestratorToken,
  ProjectForgeToken,
  ReferenceSearchToken,
  RequestsToken,
  ToolCallsToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  forgeItemTriggersOf,
  subscribeForgeItemTriggers,
} from "../../../apps/web/src/lib/server/composition/forge-items-adapters.ts";
import { startForgeItems } from "../../../apps/web/src/lib/server/composition/wire-forge-items.ts";
import { MODULES, REPO, setup } from "./support/app-setup.ts";

const ISSUE: ForgeItemRef = { kind: "issue", number: 12 };
const PULL: ForgeItemRef = { kind: "pull-request", number: 30 };
const BOTH_CHIPS = "@[cap](ref:issue/12@1) and @[limit](ref:pull-request/30@1)";
const ISSUE_CHIP = "@[cap](ref:issue/12@1)";

/** Records the numbers of every batch read; `hold` keeps the next answers back. */
function watchReads(forge: InMemoryForge) {
  const real = forge.getItems.bind(forge);
  const calls: (readonly number[])[] = [];
  let gate = Promise.withResolvers<void>();
  let called = Promise.withResolvers<void>();
  let answered = Promise.withResolvers<void>();
  gate.resolve();
  forge.getItems = async (repo, numbers) => {
    calls.push([...numbers].toSorted((a, b) => a - b));
    called.resolve();
    await gate.promise;
    const answer = await real(repo, numbers);
    answered.resolve();
    return answer;
  };
  return {
    calls,
    hold() {
      gate = Promise.withResolvers<void>();
      called = Promise.withResolvers<void>();
      answered = Promise.withResolvers<void>();
      return { called: called.promise, answered: answered.promise, release: gate.resolve };
    },
  };
}

/** One turn of the event loop: every already resolved chain has run. */
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

const warnings: string[] = [];
const logger: Logger = {
  ...noopLogger,
  warn: (message, fields) => warnings.push(`${message} ${JSON.stringify(fields)}`),
};

const stores: AsyncDisposable[] = [];
afterEach(async () => {
  warnings.length = 0;
  for (const store of stores.splice(0)) await store[Symbol.asyncDispose]();
});

async function start() {
  const ts = await createTestStore<AppDatabase>({
    modules: [...MODULES, orchestratorMigrations],
  });
  stores.push(ts);
  const t = await setup({ ts, logger });
  t.forge.seedItem(REPO, { number: 11, kind: "issue", title: "Other", state: "open" });
  const created = await t.forge.createIssue(REPO, { title: "Per-IP cap", body: "Cap it" });
  if (!created.ok || created.value.number !== 12) throw new Error("fixture issue 12");
  t.forge.seedItem(REPO, { number: 30, kind: "pull-request", title: "Limit", state: "open" });
  const reads = watchReads(t.forge);
  const items = t.app.resolve(ForgeItemsToken);
  const load = (...refs: ForgeItemRef[]) => items.load(t.projectId, refs, "if-old");
  const post = async (text: string, key = "k1") => {
    const posted = await t.app
      .resolve(OrchestratorToken)
      .postUserMessage({ projectId: t.projectId, text, key });
    if (!posted.ok) throw new Error(posted.error.code);
  };
  const readItem = async (reference: string) => {
    const binding = {
      sessionId: idOf("session", "s1"),
      projectId: t.projectId,
      subject: { kind: "change", id: idOf("change", "c1") },
      role: "main",
      taskId: "t1",
    } as const;
    const answer = await t.app.resolve(ToolCallsToken).call(binding, "read_item", { reference });
    if (answer.outcome !== "ok") throw new Error(answer.outcome);
    return answer.data;
  };
  const projectForge = async () => {
    const found = await t.app.resolve(ProjectForgeToken).forProject(t.projectId);
    if (!found.ok) throw new Error(found.error.code);
    return found.value.forge;
  };
  const stateOf = async (ref: ForgeItemRef) => {
    const [found] = await items.lookup(t.projectId, [ref]);
    return found?.status === "known" ? found.item.state : found?.status;
  };
  return { ...t, reads, items, load, post, readItem, projectForge, stateOf };
}

async function started() {
  const t = await start();
  startForgeItems(t.app);
  return t;
}

test("Forge items resolve", async () => {
  const t = await started();
  await t.load(ISSUE);
  const found = await t.app
    .resolve(ReferenceSearchToken)
    .resolve(t.projectId, { kind: "issue", id: "12", version: 1 });
  expect(found).toMatchObject({ status: "current", item: { title: "Per-IP cap" } });
  await t.app.dispose();
});

describe("after disposal", () => {
  const storedRows = async (path: string) => {
    const db = openStore<AppDatabase>(path);
    try {
      return [
        ...(await db.selectFrom("forge_items").selectAll().execute()),
        ...(await db.selectFrom("forge_item_misses").selectAll().execute()),
      ];
    } finally {
      await db.destroy();
    }
  };

  test("Late answer after disposal", async () => {
    const t = await started();
    const held = t.reads.hold();
    const loading = t.load(ISSUE);
    await held.called;
    await t.app.dispose();
    held.release();
    await held.answered;
    await settled();
    expect(await loading).toEqual([{ status: "unread" }]);
    expect(await storedRows(t.ts.path)).toEqual([]);
    expect(warnings).toEqual([]);
  });

  test("a project read that ends after disposal asks the forge for nothing", async () => {
    const ts = await createTestStore<AppDatabase>({ modules: MODULES });
    stores.push(ts);
    const gate = Promise.withResolvers<void>();
    const asked = Promise.withResolvers<void>();
    let holding = false;
    const t = await setup({
      ts,
      logger,
      wrapProjectForge: (inner) => ({
        forProject: async (id) => {
          if (holding) {
            asked.resolve();
            await gate.promise;
          }
          return inner.forProject(id);
        },
      }),
    });
    const reads = watchReads(t.forge);
    holding = true;
    const loading = t.app.resolve(ForgeItemsToken).load(t.projectId, [ISSUE], "now");
    await asked.promise;
    await t.app.dispose();
    gate.resolve();
    await loading;
    await settled();
    expect(reads.calls).toEqual([]);
    expect(await storedRows(ts.path)).toEqual([]);
  });

  test("an event handled after disposal reads nothing and fails nothing", async () => {
    const t = await start();
    const gate = Promise.withResolvers<void>();
    t.bus.subscribe("chat.message-posted", () => gate.promise);
    t.bus.subscribe("pull-request.checks-changed", () => gate.promise);
    startForgeItems(t.app);
    const posting = t.bus.publish([
      {
        id: idOf("event", "late-1"),
        type: "chat.message-posted",
        occurredAt: new Date(0),
        projectId: t.projectId,
        payload: { messageId: "msg-1", author: "user" },
      },
      {
        id: idOf("event", "late-2"),
        type: "pull-request.checks-changed",
        occurredAt: new Date(0),
        projectId: t.projectId,
        payload: { changeId: idOf("change", "c1"), number: 30, state: "success" },
      },
    ]);
    await t.app.dispose();
    gate.resolve();
    expect((await posting).failures).toEqual([]);
    await settled();
    expect(t.reads.calls).toEqual([]);
    expect(await storedRows(t.ts.path)).toEqual([]);
    expect(warnings).toEqual([]);
  });

  test("a message read that fails because the store closed is dropped", async () => {
    const bus = new InMemoryEventBus();
    const gate = Promise.withResolvers<never>();
    const reads: unknown[] = [];
    const triggers = forgeItemTriggersOf(
      {
        load: async (...args) => {
          reads.push(args);
          return [];
        },
      },
      noopLogger,
    );
    subscribeForgeItemTriggers(bus, { chat: { get: () => gate.promise }, triggers });
    const posting = bus.publish([
      {
        id: idOf("event", "late-3"),
        type: "chat.message-posted",
        occurredAt: new Date(0),
        projectId: idOf("project", "p1"),
        payload: { messageId: "msg-1", author: "user" },
      },
    ]);
    triggers.stop();
    gate.reject(new Error("driver has already been destroyed"));
    expect((await posting).failures).toEqual([]);
    expect(reads).toEqual([]);
  });

  test("a message read that fails while running is reported to the publisher", async () => {
    const bus = new InMemoryEventBus();
    const triggers = forgeItemTriggersOf({ load: async () => [] }, noopLogger);
    const broken = new Error("broken");
    subscribeForgeItemTriggers(bus, { chat: { get: () => Promise.reject(broken) }, triggers });
    const report = await bus.publish([
      {
        id: idOf("event", "late-4"),
        type: "chat.message-posted",
        occurredAt: new Date(0),
        projectId: idOf("project", "p1"),
        payload: { messageId: "msg-1", author: "user" },
      },
    ]);
    expect(report.failures.map((f) => f.error)).toEqual([broken]);
  });

  test("a write that ends after disposal is answered and stores nothing", async () => {
    const t = await started();
    const port = await t.projectForge();
    await t.app.dispose();
    expect((await port.closeIssue(REPO, 12)).ok).toBe(true);
    await settled();
    expect(await storedRows(t.ts.path)).toEqual([]);
  });
});

describe("events", () => {
  test("Sent message forces a read", async () => {
    const t = await started();
    await t.load(ISSUE, PULL);
    t.reads.calls.length = 0;
    const held = t.reads.hold();
    await t.post(BOTH_CHIPS);
    await held.called;
    expect(t.reads.calls).toEqual([[12, 30]]);
    held.release();
    await t.load(ISSUE, PULL);
    await t.app.dispose();
  });

  test("a failed read does not fail the message", async () => {
    const t = await started();
    t.forge.failNext("getItems", "unavailable");
    const held = t.reads.hold();
    await t.post(ISSUE_CHIP);
    await held.called;
    const loading = t.load(ISSUE);
    await settled();
    held.release();
    expect(await loading).toEqual([{ status: "unread" }]);
    await t.app.dispose();
  });

  test("the read is running before the next subscriber of the message runs", async () => {
    const t = await started();
    await t.load(ISSUE);
    t.forge.setItemState(REPO, 12, "closed");
    const held = t.reads.hold();
    let joined: ReturnType<typeof t.load> | undefined;
    t.bus.subscribe("chat.message-posted", () => {
      joined = t.load(ISSUE);
    });
    await t.post(ISSUE_CHIP);
    await held.called;
    held.release();
    expect(await joined).toMatchObject([{ item: { state: "closed" } }]);
    await t.app.dispose();
  });

  test("Orchestrator message forces nothing", async () => {
    const t = await started();
    await t.load(ISSUE);
    t.reads.calls.length = 0;
    const posted = await t.app
      .resolve(OrchestratorToken)
      .postOrchestratorMessage({ projectId: t.projectId, text: ISSUE_CHIP, key: "o1" });
    expect(posted.ok).toBe(true);
    await t.load(ISSUE);
    expect(t.reads.calls).toEqual([]);
    await t.app.dispose();
  });

  test("Agent gets the forced read", async () => {
    const t = await started();
    await t.load(ISSUE, PULL);
    t.forge.setItemState(REPO, 12, "closed");
    const held = t.reads.hold();
    await t.post(ISSUE_CHIP);
    let answered = false;
    const reading = t.readItem("ref:issue/12@1").finally(() => {
      answered = true;
    });
    await t.readItem("ref:pull-request/30@1");
    await settled();
    expect(answered).toBe(false);
    held.release();
    expect(await reading).toMatchObject({ item: { state: "closed" } });
    await t.app.dispose();
  });

  test("Checks changed", async () => {
    const t = await started();
    const held = t.reads.hold();
    await t.bus.publish([
      {
        id: idOf("event", "checks-1"),
        type: "pull-request.checks-changed",
        occurredAt: new Date(0),
        projectId: t.projectId,
        payload: { changeId: idOf("change", "c1"), number: 30, state: "success" },
      },
    ]);
    await held.called;
    expect(t.reads.calls).toEqual([[30]]);
    held.release();
    await t.load(PULL);
    await t.app.dispose();
  });
});

describe("the triggers", () => {
  const checksChanged = {
    id: idOf("event", "checks-2"),
    type: "pull-request.checks-changed",
    occurredAt: new Date(0),
    projectId: idOf("project", "p1"),
    payload: { changeId: idOf("change", "c1"), number: 30, state: "success" },
  } as const;
  const chat = { get: async () => undefined };

  test("publishing does not wait for a load that never ends", async () => {
    const bus = new InMemoryEventBus();
    const never = Promise.withResolvers<never>().promise;
    const triggers = forgeItemTriggersOf({ load: () => never }, noopLogger);
    subscribeForgeItemTriggers(bus, { chat, triggers });
    expect((await bus.publish([checksChanged])).failures).toEqual([]);
  });

  test("a rejected load is logged with the project and the error name only", async () => {
    const bus = new InMemoryEventBus();
    const load = () => Promise.reject(new TypeError("title of issue 12"));
    subscribeForgeItemTriggers(bus, { chat, triggers: forgeItemTriggersOf({ load }, logger) });
    await bus.publish([checksChanged]);
    await settled();
    expect(warnings).toEqual([
      'forge items load failed {"projectId":"p1","errorName":"TypeError"}',
    ]);
  });
});

describe("own forge writes", () => {
  const merge = (port: ForgePort) =>
    port.squashMerge(REPO, 30, { expectedHeadSha: "seed-sha-30", title: "t", message: "m" });

  test("Merge is shown", async () => {
    const t = await started();
    await t.load(PULL);
    expect((await merge(await t.projectForge())).ok).toBe(true);
    await t.load(PULL);
    expect(await t.stateOf(PULL)).toBe("merged");
    expect(t.reads.calls).toEqual([[30], [30]]);
    await t.app.dispose();
  });

  test("an unavailable close is read again and answered unchanged", async () => {
    const t = await started();
    await t.load(ISSUE);
    t.forge.failNext("closeIssue", "unavailable");
    const port = await t.projectForge();
    expect(await port.closeIssue(REPO, 12)).toMatchObject({ error: { code: "unavailable" } });
    await t.load(ISSUE);
    expect(t.reads.calls).toEqual([[12], [12]]);
    await t.app.dispose();
  });

  test("Label starts no read", async () => {
    const t = await started();
    await t.load(ISSUE);
    expect((await (await t.projectForge()).addLabels(REPO, 12, ["l"])).ok).toBe(true);
    await t.load(ISSUE);
    expect(t.reads.calls).toEqual([[12]]);
    await t.app.dispose();
  });
});

describe("read_item", () => {
  test("Read an issue without a stored copy", async () => {
    const t = await started();
    const answer = await t.readItem("ref:issue/12@1");
    expect(answer).toMatchObject({
      status: "current",
      item: { title: "Per-IP cap", state: "open" },
    });
    expect(answer).toMatchObject({ item: { text: expect.stringContaining("Cap it") } });
    await t.app.dispose();
  });

  test("Forge down without a copy", async () => {
    const t = await started();
    t.forge.failNext("getItems", "unavailable");
    expect(await t.readItem("ref:issue/12@1")).toEqual({
      status: "unavailable",
      referencedVersion: 1,
    });
    await t.app.dispose();
  });

  test("Forge down with an old copy", async () => {
    const t = await started();
    await t.load(ISSUE);
    t.clock.advance(5 * 60_000);
    t.forge.failNext("getItems", "unavailable");
    expect(await t.readItem("ref:issue/12@1")).toMatchObject({ item: { title: "Per-IP cap" } });
    expect(t.reads.calls).toEqual([[12], [12]]);
    await t.app.dispose();
  });
});

describe("evidence", () => {
  const openCiting = async (t: Awaited<ReturnType<typeof started>>) => {
    const changes = t.app.resolve(ChangesToken);
    const created = await changes.create(
      { projectId: t.projectId, base: "per-ip-cap", context: { summary: "Cap per IP" } },
      "user",
    );
    if (!created.ok) throw new Error(created.error.code);
    return t.app.resolve(RequestsToken).open({
      projectId: t.projectId,
      kind: "question",
      subject: { kind: "change", changeId: created.value.id },
      origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
      asker: idOf("session", "s1"),
      content: {
        ask: "Socket or port?",
        whyNow: "The limiter needs an address",
        evidence: [{ kind: "issue", id: "12", version: 1 }],
        options: [
          { id: "socket", label: "Socket", consequence: "uses the socket", recommended: true },
          { id: "port", label: "Port", consequence: "uses the port", recommended: false },
        ],
        ifNotAnswered: { blocking: true, onLater: "the change waits" },
      },
    });
  };

  test("a question citing an issue opens when the forge is up", async () => {
    const t = await started();
    expect((await openCiting(t)).ok).toBe(true);
    expect(t.reads.calls).toEqual([[12]]);
    await t.app.dispose();
  });

  test("a question citing an unread issue is refused when the forge is down", async () => {
    const t = await started();
    t.forge.failNext("getItems", "unavailable");
    expect(await openCiting(t)).toMatchObject({
      ok: false,
      error: { code: "evidence-unavailable", details: { references: ["ref:issue/12@1"] } },
    });
    await t.app.dispose();
  });
});
