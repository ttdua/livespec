import { afterEach, describe, expect, test } from "bun:test";
import { changesMigrations, sqliteChangeRepositories, type Change } from "@livespec/changes";
import { domainError, err, idOf, ok, type RequestId, type SessionId } from "@livespec/contracts";
import { ManualClock, SequentialIdGenerator, noopTracer } from "@livespec/contracts/fakes";
import {
  requestsMigrations,
  sqliteRequestRepositories,
  type Request,
  type RequestsService,
} from "@livespec/requests";
import type { ReviewRequestOpener } from "@livespec/reviews";
import { sessionsMigrations } from "@livespec/session-pool";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import { createTestStore } from "@livespec/store/testing";
import {
  findingDecisionsOf,
  reviewRequestsOf,
} from "../../../apps/web/src/lib/server/composition/review-requests.ts";
import type { AppDatabase, Store } from "../../../apps/web/src/lib/server/composition/tokens.ts";

const P = idOf("project", "p-1");
const C = idOf("change", "c-1");
const MAIN = idOf("session", "main-1");

const change = (over: { mainSession?: SessionId } = {}): Change => ({
  id: C,
  projectId: P,
  name: "per-ip-cap",
  createdAt: new Date(0),
  priority: "high",
  dependsOn: [],
  context: { summary: "s", references: [], notes: [] },
  state: {
    stage: "started",
    pin: { packId: "pk", versionId: "v-1", number: 1 },
    phase: { phaseId: "review", kind: "review", iteration: 2 },
    paused: false,
    mainSessionOpened: over.mainSession !== undefined,
    startedAt: new Date(0),
    changeIterations: 0,
    leftPlan: true,
    phaseIterations: {},
  },
  version: 3,
});

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

/** The review requests read who holds the main role from the stored sessions. */
async function storeMain(db: Store, id: SessionId): Promise<void> {
  await sqliteSessionRepository(db).insert({
    id,
    projectId: P,
    subject: { kind: "change", id: C },
    role: "main",
    generation: 1,
    taskId: `change:${C}`,
    cwd: "/w",
    work: { kind: "main", phase: "review", areas: [], ui: false },
    phaseKind: "review",
    pack: null,
    priority: "normal",
    paused: false,
    createdAt: new Date(0),
  });
}

async function setup(
  options: { mainSession?: SessionId; answer?: "allowing" | "not-allowing" | "pending" } = {},
) {
  const store = await createTestStore<AppDatabase>({
    modules: [changesMigrations, requestsMigrations, sessionsMigrations],
  });
  disposers.push(() => store.dispose());
  await sqliteChangeRepositories(store.db).insert(change(options));
  if (options.mainSession !== undefined) await storeMain(store.db, options.mainSession);
  const clock = new ManualClock(new Date("2026-12-20T10:00:00Z"));
  const adapter = reviewRequestsOf({
    store: store.db,
    clock,
    requests: {
      repos: sqliteRequestRepositories,
      clock,
      ids: new SequentialIdGenerator(),
      tracer: noopTracer,
    },
    answers: () => ({ stuckAnswer: async () => options.answer ?? "pending" }),
  });
  const requests = sqliteRequestRepositories(store.db);
  const run = <T>(work: (open: ReviewRequestOpener) => Promise<T>) =>
    adapter.transact((_unit, open) => work(open));
  return { adapter, requests, run, store };
}

const stuck = { projectId: P, changeId: C, subject: "s", rounds: 3, key: "k" };

const decision = {
  projectId: P,
  changeId: C,
  findingRef: "ref:finding/f-1@2",
  title: "Missing index",
  reason: "out of scope",
  consequences: { "fix-here": "a", "new-change": "b", shaping: "c", skip: "d" },
  key: "finding:f-1:decision:1",
};

async function openedDecision(
  h: Awaited<ReturnType<typeof setup>>,
  req: typeof decision = decision,
): Promise<RequestId> {
  const { value } = await h.run((open) => open.openDecision(req));
  if (!value.ok) throw new Error(value.error.message);
  return value.value;
}

describe("reviewRequestsOf", () => {
  test("raiseStuck stores continue and stop with the change's phase as origin, idempotent by key", async () => {
    const h = await setup();
    const { value: id, events } = await h.run((open) => open.raiseStuck(stuck));
    const { value: again } = await h.run((open) => open.raiseStuck(stuck));
    expect(again).toBe(id);
    expect(await h.requests.listWaiting(P)).toHaveLength(1);
    expect(await h.requests.get(id)).toMatchObject({
      kind: "stuck",
      subject: { kind: "change", changeId: C },
      origin: { phaseId: "review", phaseKind: "review", iteration: 2 },
      content: {
        evidence: [{ kind: "change", id: C, version: 3 }],
        options: [{ id: "continue" }, { id: "stop" }],
      },
    });
    expect(events).toMatchObject([{ type: "request.opened", payload: { requestId: id } }]);
  });

  test("openDecision cites the finding and the change, asked by the main session", async () => {
    const h = await setup({ mainSession: MAIN });
    const id = await openedDecision(h);
    const stored = await h.requests.get(id);
    expect(stored).toMatchObject({
      kind: "scope-decision",
      asker: MAIN,
      origin: { phaseId: "review", phaseKind: "review", iteration: 2 },
      content: {
        evidence: [
          { kind: "finding", id: "f-1", version: 2 },
          { kind: "change", id: C, version: 3 },
        ],
      },
    });
    expect(stored?.content.options.find((o) => o.id === "skip")?.requiresNotes).toBe(true);
  });

  test("openDecision twice with one key stores one request", async () => {
    const h = await setup();
    const id = await openedDecision(h);
    expect(await openedDecision(h)).toBe(id);
    expect(await h.requests.listWaiting(P)).toHaveLength(1);
  });

  test("without a main session the request has no asker", async () => {
    const h = await setup();
    const stored = await h.requests.get(await openedDecision(h));
    expect(stored?.asker).toBeUndefined();
  });

  test("a change that is not started refuses a decision and rejects a Stuck request", async () => {
    const h = await setup();
    const waiting = idOf("change", "c-2");
    await sqliteChangeRepositories(h.store.db).insert({
      ...change(),
      id: waiting,
      name: "not-started-yet",
      state: { stage: "not-started" },
    });
    for (const changeId of [idOf("change", "nope"), waiting]) {
      const { value } = await h.run((open) => open.openDecision({ ...decision, changeId }));
      expect(!value.ok && value.error.code).toBe("invalid-request");
      await expect(h.run((open) => open.raiseStuck({ ...stuck, changeId }))).rejects.toThrow(
        "not started",
      );
    }
    expect(await h.requests.listWaiting(P)).toEqual([]);
  });

  test("a text that is no finding reference or a refused request is invalid-request", async () => {
    const h = await setup();
    for (const patch of [{ findingRef: "ref:requirement/r-1" }, { reason: "" }]) {
      const { value } = await h.run((open) => open.openDecision({ ...decision, ...patch }));
      expect(!value.ok && value.error.code).toBe("invalid-request");
    }
    await expect(h.run((open) => open.raiseStuck({ ...stuck, key: "" }))).rejects.toThrow(
      "refused",
    );
    expect(await h.requests.listWaiting(P)).toEqual([]);
  });

  test("withdrawDecision withdraws an open request and leaves a closed or unknown one", async () => {
    const h = await setup();
    const id = await openedDecision(h);
    const { events } = await h.run((open) => open.withdrawDecision(id, "fixed"));
    expect((await h.requests.get(id))?.state).toMatchObject({
      stage: "withdrawn",
      reason: "fixed",
    });
    expect(events).toMatchObject([{ type: "request.withdrawn", payload: { requestId: id } }]);
    const again = await h.run(async (open) => {
      await open.withdrawDecision(id, "later");
      await open.withdrawDecision(idOf("request", "nope"), "later");
    });
    expect(again.events).toEqual([]);
    expect((await h.requests.get(id))?.state).toMatchObject({ reason: "fixed" });
  });

  test("work that throws leaves no request and no withdrawal", async () => {
    const h = await setup();
    const id = await openedDecision(h);
    const run = h.run(async (open) => {
      await open.raiseStuck(stuck);
      await open.withdrawDecision(id, "fixed");
      throw new Error("boom");
    });
    await expect(run).rejects.toThrow("boom");
    expect((await h.requests.listWaiting(P)).map((r) => r.id)).toEqual([id]);
    expect((await h.requests.get(id))?.state.stage).toBe("open");
  });

  test("Stuck answers map to continue, not-continue and pending", async () => {
    for (const [given, expected] of [
      ["allowing", "continue"],
      ["not-allowing", "not-continue"],
      ["pending", "pending"],
    ] as const) {
      const h = await setup({ answer: given });
      expect(await h.adapter.stuckAnswer(C, idOf("request", "r-1"))).toBe(expected);
    }
  });
});

describe("findingDecisionsOf", () => {
  const id = idOf("request", "r-1");
  const answeredIn = (state: Request["state"]) =>
    findingDecisionsOf(() => ({
      // Only `state` is read.
      get: async () => ok({ state }) as unknown as ReturnType<RequestsService["get"]>,
    })).answered([id]);

  test("an answered request reports its option and notes", async () => {
    const answer = {
      optionId: "skip",
      notes: "why",
      comments: [],
      at: new Date(0),
      actor: "user",
    } as const;
    expect(await answeredIn({ stage: "answered", answer })).toEqual(
      new Map([[id, { option: "skip", notes: "why" }]]),
    );
  });

  test("a withdrawn request reports withdrawn", async () => {
    expect(await answeredIn({ stage: "withdrawn", reason: "r", at: new Date(0) })).toEqual(
      new Map([[id, "withdrawn"]]),
    );
  });

  test("an open or unknown request is not reported", async () => {
    expect(await answeredIn({ stage: "open", awaitingRevision: false })).toEqual(new Map());
    const unknown = findingDecisionsOf(() => ({
      get: async () => err(domainError("request-not-found", "nope")),
    }));
    expect(await unknown.answered([id])).toEqual(new Map());
  });
});
