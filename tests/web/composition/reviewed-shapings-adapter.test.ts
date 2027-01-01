import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type SessionId, type ShapingId } from "@livespec/contracts";
import { SequentialIdGenerator, noopTracer } from "@livespec/contracts/fakes";
import {
  openInUnit,
  sqliteRequestRepositories,
  type InUnitDeps,
  type NewRequest,
  type RequestUnit,
} from "@livespec/requests";
import { sessionsMigrations } from "@livespec/session-pool";
import { createRoleHolders, sqliteSessionRepository } from "@livespec/session-pool/server";
import { createTestStore } from "@livespec/store/testing";
import {
  reviewedShapingsOf,
  shapingSessionOf,
} from "../../../apps/web/src/lib/server/composition/reviewed-shapings.ts";
import {
  RequestsToken,
  ShapingsToken,
  UserAnswersToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { ShapingsDepsToken } from "../../../apps/web/src/lib/server/composition/wire-shapings.ts";
import { answerReview, approvable, issueSource, setup } from "./support/app-setup.ts";

/** A second review of the Shaping, standing for the rows the caller writes through the unit. */
const WRITTEN = idOf("request", "written-in-the-unit");

/** An approval of `BRIEF` as the user sends it, with nothing edited and no words. */
const UNEDITED = {
  notes: "",
  comments: [],
  proposal: [{ base: "per-ip-cap", priority: "normal", dependsOn: [], name: "per-ip-cap" }],
};

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const dispose of disposers.splice(0).toReversed()) await dispose();
});

async function wired() {
  const w = await setup();
  disposers.push(() => w.app.dispose());
  return w;
}

/** A Shaping in review on the wired app, the adapter over its store, and reads of both sides. */
async function inReview() {
  const w = await wired();
  const shapingId = await approvable(w.app, w.projectId);
  const shapings = w.app.resolve(ShapingsDepsToken);
  const adapter = reviewedShapingsOf({ store: w.ts.db, clock: w.clock, shapings });
  const shaping = async () => {
    const found = await w.app.resolve(ShapingsToken).get(shapingId);
    if (!found.ok) throw new Error(found.error.code);
    return found.value;
  };
  const { state } = await shaping();
  if (state.stage !== "active" || state.review === undefined) throw new Error("not in review");
  const requestId = state.review.requestId;
  const requestDeps = (): InUnitDeps => {
    const ids = new SequentialIdGenerator();
    return {
      repos: sqliteRequestRepositories,
      clock: w.clock,
      ids: { next: (kind) => (kind === "request" ? idOf(kind, WRITTEN) : ids.next(kind)) },
      tracer: noopTracer,
    };
  };
  const review: NewRequest = {
    projectId: w.projectId,
    kind: "shaping-review",
    subject: { kind: "shaping", shapingId },
    content: {
      ask: "Review the shaping",
      whyNow: "The brief is submitted",
      evidence: [{ kind: "shaping", id: shapingId, version: 1 }],
      ifNotAnswered: { blocking: true, onLater: "The shaping waits" },
    },
  };
  /** Stores the request `WRITTEN` through `unit`. */
  const openReview = async (unit: RequestUnit) => {
    const opened = await openInUnit(requestDeps(), unit, review);
    if (!opened.ok) throw new Error(opened.error.code);
  };
  return {
    ...w,
    adapter,
    shapings,
    shapingId,
    requestId,
    shaping,
    openReview,
    storedRequest: () => sqliteRequestRepositories(w.ts.db).get(WRITTEN),
    changeNames: async () =>
      (await w.ts.db.selectFrom("change").select("name").execute()).map((c) => c.name),
  };
}

describe("reviewedShapingsOf", () => {
  test("hands out the current version, read in the transaction", async () => {
    const h = await inReview();
    const versionOf = async (id: ShapingId) =>
      (await h.adapter.transact((_unit, shaping) => shaping.version(id))).value;
    expect(await versionOf(h.shapingId)).toBe(1);
    const added = await h.app
      .resolve(ShapingsToken)
      .addSources(h.shapingId, [{ ...issueSource, number: 2 }], "agent");
    expect(added.ok).toBe(true);
    expect(await versionOf(h.shapingId)).toBe(2);
    expect(await versionOf(idOf("shaping", "nope"))).toBeUndefined();
  });

  test("an approval commits its changes with the rows written through the unit", async () => {
    const h = await inReview();
    const { events } = await h.adapter.transact(async (unit, shaping) => {
      const { shapingId, requestId } = h;
      expect(await shaping.approve({ shapingId, requestId, ...UNEDITED })).toEqual({
        kind: "approved",
      });
      await h.openReview(unit);
    });
    expect((await h.shaping()).state.stage).toBe("approved");
    expect(await h.changeNames()).toEqual(["per-ip-cap"]);
    expect((await h.storedRequest())?.kind).toBe("shaping-review");
    const types = events.map((e) => e.type);
    expect(types).toContain("shaping.approved");
    expect(types.at(-1)).toBe("request.opened");
  });

  test("work that throws after the approval leaves neither", async () => {
    const h = await inReview();
    const before = await h.shaping();
    const run = h.adapter.transact(async (unit, shaping) => {
      await h.openReview(unit);
      const { shapingId, requestId } = h;
      expect((await shaping.approve({ shapingId, requestId, ...UNEDITED })).kind).toBe("approved");
      throw new Error("boom");
    });
    await expect(run).rejects.toThrow("boom");
    expect(await h.shaping()).toEqual(before);
    expect(await h.changeNames()).toEqual([]);
    expect(await h.storedRequest()).toBeUndefined();
  });

  test("Request changes starts the next round with the note", async () => {
    const h = await inReview();
    await h.adapter.transact(async (_unit, shaping) => {
      const { shapingId, requestId } = h;
      const done = await shaping.requestChanges({ shapingId, requestId, note: "Split the cap" });
      expect(done.ok).toBe(true);
    });
    const after = await h.shaping();
    expect(after.round).toBe(2);
    const steps = await h.app.resolve(ShapingsToken).timeline(h.shapingId);
    expect(JSON.stringify(steps)).toContain("Split the cap");
  });

  test("a refusal keeps the Shaping's code", async () => {
    const h = await inReview();
    const { value } = await h.adapter.transact((_unit, shaping) =>
      shaping.approve({
        shapingId: h.shapingId,
        requestId: idOf("request", "other"),
        ...UNEDITED,
      }),
    );
    expect(value.kind === "refused" && value.error.code).toBe("not-in-review");
  });

  test("a taken name is reported as names that changed", async () => {
    const h = await inReview();
    const [shown] = UNEDITED.proposal;
    const proposal = [{ ...shown, name: "per-ip-cap-2" }];
    const { value } = await h.adapter.transact((_unit, shaping) =>
      shaping.approve({
        shapingId: h.shapingId,
        requestId: h.requestId,
        ...UNEDITED,
        proposal,
      }),
    );
    expect(value).toEqual({ kind: "names-changed" });
  });

  test("the limit is read before the transaction", async () => {
    const h = await inReview();
    let reads = 0;
    const adapter = reviewedShapingsOf({
      store: h.ts.db,
      clock: h.clock,
      shapings: {
        ...h.shapings,
        limit: {
          max: async () => {
            await h.ts.db.selectFrom("shaping").select("id").execute();
            reads += 1;
            return 3;
          },
        },
      },
    });
    await adapter.transact(async (_unit, shaping) => {
      expect(reads).toBe(1);
      const { shapingId, requestId } = h;
      expect((await shaping.approve({ shapingId, requestId, ...UNEDITED })).kind).toBe("approved");
    });
    expect(reads).toBe(1);
  });

  test("the wired user answers approve the Shaping of a stored review", async () => {
    const h = await inReview();
    const read = await h.app.resolve(RequestsToken).get(h.requestId);
    if (!read.ok) throw new Error(read.error.code);
    const answered = await h.app.resolve(UserAnswersToken).answer(h.requestId, {
      optionId: "approve",
      proposal: UNEDITED.proposal,
      contentVersion: read.value.contentVersion,
    });
    expect(answered.ok && answered.value.state.stage).toBe("answered");
    expect((await h.shaping()).state.stage).toBe("approved");
    expect(await h.changeNames()).toEqual(["per-ip-cap"]);
  });
});

describe("Any resolution order", () => {
  type App = Awaited<ReturnType<typeof wired>>["app"];
  const shapings = (app: App) => app.resolve(ShapingsToken);
  const requests = (app: App) => app.resolve(RequestsToken);
  const answers = (app: App) => app.resolve(UserAnswersToken);

  test.each([
    { first: "the Shapings service", resolveFirst: shapings, others: [requests, answers] },
    { first: "the requests service", resolveFirst: requests, others: [answers, shapings] },
    { first: "the user answers", resolveFirst: answers, others: [shapings, requests] },
  ])("$first first", async ({ resolveFirst, others }) => {
    const { app, projectId } = await wired();
    expect(resolveFirst(app)).toBeDefined();
    const id = await approvable(app, projectId);
    expect((await answerReview(app, id, "approve")).ok).toBe(true);
    const approved = await app.resolve(ShapingsToken).get(id);
    expect(approved.ok && approved.value.state.stage).toBe("approved");
    for (const resolve of others) expect(resolve(app)).toBeDefined();
  });
});

describe("shapingSessionOf", () => {
  const SHAPING = idOf("shaping", "s-1");

  async function sessions() {
    const store = await createTestStore<AppDatabase>({ modules: [sessionsMigrations] });
    disposers.push(() => store.dispose());
    const repo = sqliteSessionRepository(store.db);
    let opened = 0;
    let isActive = true;
    const shapingSession = shapingSessionOf(createRoleHolders(repo), async ({ subject }) => {
      expect(subject).toEqual({ kind: "shaping", id: SHAPING });
      return isActive;
    });
    const open = async (role: "shaping" | "scout"): Promise<SessionId> => {
      opened += 1;
      const id = idOf("session", `${role}-${opened}`);
      await repo.insert({
        id,
        projectId: idOf("project", "p-1"),
        subject: { kind: "shaping", id: SHAPING },
        role,
        generation: role === "shaping" ? opened : null,
        taskId: `task-${opened}`,
        cwd: "/w",
        work: role === "shaping" ? { kind: "shaping" } : { kind: "scout" },
        phaseKind: null,
        pack: null,
        priority: "normal",
        paused: false,
        createdAt: new Date(opened * 1000),
      });
      return id;
    };
    const closeShaping = () => {
      isActive = false;
    };
    return { repo, open, closeShaping, current: () => shapingSession.ofShaping(SHAPING) };
  }

  test("the newest session is returned", async () => {
    const s = await sessions();
    const first = await s.open("shaping");
    await s.repo.setState(first, "closed");
    const second = await s.open("shaping");
    expect(await s.current()).toBe(second);
  });

  test.each(["failed", "closed"] as const)("a %s newest session is returned", async (state) => {
    const s = await sessions();
    await s.open("shaping");
    const ended = await s.open("shaping");
    await s.repo.setState(ended, state);
    expect(await s.current()).toBe(ended);
  });

  test("a closed Shaping gives none", async () => {
    const s = await sessions();
    await s.open("shaping");
    s.closeShaping();
    expect(await s.current()).toBeUndefined();
  });

  test("scouts are ignored", async () => {
    const s = await sessions();
    const shaping = await s.open("shaping");
    await s.open("scout");
    expect(await s.current()).toBe(shaping);
  });

  test("a Shaping without a session gives none", async () => {
    const s = await sessions();
    expect(await s.current()).toBeUndefined();
    await s.open("scout");
    expect(await s.current()).toBeUndefined();
  });
});
