import { describe, expect, test } from "bun:test";
import type { Change } from "@livespec/changes";
import { domainError, err, idOf, ok, type RequestId, type SessionId } from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { createInputQueue, inputsMigrations, sqliteInputsRepositories } from "@livespec/inputs";
import type { PackVersion } from "@livespec/packs";
import type { Resolution } from "@livespec/references/server";
import type { Request } from "@livespec/requests";
import { createTestStore } from "@livespec/store/testing";
import type { Receipt } from "@livespec/units";
import {
  findingDecisionsOf,
  reviewRequestsOf,
} from "../../../apps/web/src/lib/server/composition/review-requests.ts";
import {
  changeFactsOf,
  fixEvidenceOf,
  followUpWorkOf,
  handoffInputsOf,
  reviewLimitsOf,
} from "../../../apps/web/src/lib/server/composition/reviews-adapters.ts";

const P = idOf("project", "p-1");
const C = idOf("change", "c-1");
const MAIN = idOf("session", "main-1");
const DIR = "/repo";

const started = (over: { mainSession?: SessionId; versionId?: string } = {}): Change => ({
  id: C,
  projectId: P,
  name: "per-ip-cap",
  createdAt: new Date(0),
  priority: "high",
  dependsOn: [],
  context: { summary: "s", references: [], notes: [] },
  state: {
    stage: "started",
    pin: { packId: "pk", versionId: over.versionId ?? "v-1", number: 1 },
    phase: { phaseId: "review", kind: "review", iteration: 2 },
    paused: false,
    ...(over.mainSession === undefined ? {} : { mainSession: over.mainSession }),
    sessionGeneration: 1,
    startedAt: new Date(0),
    changeIterations: 0,
    leftPlan: true,
    phaseIterations: {},
  },
  version: 3,
});

const changesOf = (change: Change | undefined) => ({ get: async () => change });

describe("changeFactsOf", () => {
  test("a started change reports its phase checks from the pinned flow", async () => {
    const facts = changeFactsOf({
      changes: changesOf(started({ mainSession: MAIN })),
      listing: () => {
        throw new Error("get must not list");
      },
      flows: {
        flow: async () => ({
          phases: [{ id: "review", kind: "review", gate: "self", checks: ["review-clean"] }],
          changeIterations: 3,
        }),
      },
    });
    expect(await facts.get(C)).toEqual({
      id: C,
      projectId: P,
      name: "per-ip-cap",
      stage: "started",
      phase: { id: "review", kind: "review", iteration: 2, checks: ["review-clean"] },
      status: "running",
      priority: "high",
      mainSession: MAIN,
    });
  });
});

/** A git with one change worktree: base → fix → merge-of-fix; `reviewed` is base. */
async function history() {
  const git = new InMemoryGit();
  git.createRemote("https://x.test/r.git", { "a.ts": "1" });
  const cloned = await git.clone("https://x.test/r.git", DIR);
  if (!cloned.ok) throw new Error(cloned.error.code);
  const base = await git.resolveRef(DIR, "HEAD");
  await git.writeFile(DIR, "a.ts", "2");
  const fix = await git.commitAll(DIR, { message: "fix" });
  await git.writeFile(DIR, "a.ts", "3");
  const later = await git.commitAll(DIR, { message: "later" });
  if (!base.ok || !fix.ok || !later.ok) throw new Error("history");
  return { git, base: base.value, fix: fix.value.sha, later: later.value.sha };
}

const receipt = (sha: string, over: Partial<Receipt> = {}): Receipt => ({
  unitId: idOf("unit", "u-1"),
  seq: 1,
  kind: "finish",
  digest: "d",
  sha,
  run: { outcome: "green", outputTail: "" },
  outcome: "green",
  merge: { sha: "m" },
  actor: "agent",
  at: new Date(0),
  ...over,
});

function evidence(git: InMemoryGit, receipts: readonly Receipt[], resolution?: Resolution) {
  return fixEvidenceOf({
    units: { receipts: async () => receipts },
    // The change path of this ref is the clone's `.worktrees/c`; the fake git maps it to DIR.
    refs: async () => ({ projectId: P, ref: { root: "/", owner: "o", repo: "r", change: "c" } }),
    git: { isAncestor: (_dir, a, d) => git.isAncestor(DIR, a, d) },
    search: {
      resolve: async (_p, reference) =>
        resolution ?? { status: "missing", referencedVersion: reference.version },
    },
  });
}

describe("fixEvidenceOf.commitVerified", () => {
  test("a commit covered by a green merged unit head after the reviewed sha is verified", async () => {
    const h = await history();
    expect(await evidence(h.git, [receipt(h.later)]).commitVerified(C, h.fix, h.base)).toBe(true);
    expect(await evidence(h.git, [receipt(h.fix)]).commitVerified(C, h.fix, h.base)).toBe(true);
  });

  test("a commit the round already reviewed is not verified", async () => {
    const h = await history();
    expect(await evidence(h.git, [receipt(h.later)]).commitVerified(C, h.fix, h.later)).toBe(false);
  });

  test("red, unmerged or conflicting receipts and later commits verify nothing", async () => {
    const h = await history();
    for (const r of [
      receipt(h.later, { outcome: "red" }),
      receipt(h.later, { merge: { conflict: ["a.ts"] } }),
      receipt(h.fix, { kind: "start" }),
      receipt(h.base),
    ]) {
      expect(await evidence(h.git, [r]).commitVerified(C, h.fix, h.base)).toBe(false);
    }
    const { merge: _merge, ...unmerged } = receipt(h.later);
    expect(await evidence(h.git, [unmerged]).commitVerified(C, h.fix, h.base)).toBe(false);
  });

  test("an unknown commit is not verified", async () => {
    const h = await history();
    expect(await evidence(h.git, [receipt(h.later)]).commitVerified(C, "nope", h.base)).toBe(false);
  });
});

describe("fixEvidenceOf.refVersion", () => {
  const item = (version: number): Resolution => ({
    status: "changed",
    referencedVersion: 1,
    item: {
      kind: "requirement",
      id: "r-1",
      version,
      title: "t",
      path: "",
      text: "",
      state: "open",
      open: true,
      updatedAt: new Date(0),
    },
  });

  test("the indexed item's current version, with or without a version in the ref", async () => {
    const h = await history();
    const fx = evidence(h.git, [], item(4));
    expect(await fx.refVersion(P, "ref:requirement/r-1")).toBe(4);
    expect(await fx.refVersion(P, "ref:requirement/r-1@2")).toBe(4);
  });

  test("a missing item or text that is not a reference has no version", async () => {
    const h = await history();
    expect(await evidence(h.git, []).refVersion(P, "ref:requirement/r-1")).toBeUndefined();
    expect(await evidence(h.git, [], item(4)).refVersion(P, "src/a.ts")).toBeUndefined();
  });
});

describe("reviewLimitsOf", () => {
  const packs = (loops: Record<string, number>) => ({
    version: async (): Promise<PackVersion> =>
      // Only `manifest.loops` is read.
      ({ manifest: { loops } }) as unknown as PackVersion,
  });

  test("the pinned pack's review_rounds, else 3", async () => {
    expect(
      await reviewLimitsOf(changesOf(started()), packs({ review_rounds: 5 })).reviewRounds(C),
    ).toBe(5);
    expect(await reviewLimitsOf(changesOf(started()), packs({})).reviewRounds(C)).toBe(3);
    expect(
      await reviewLimitsOf(changesOf(undefined), packs({ review_rounds: 5 })).reviewRounds(C),
    ).toBe(3);
  });
});

/** What the adapters pass to `open`, as they build it. */
type Opened = {
  kind: string;
  asker?: SessionId;
  content: { options?: { id: string; requiresNotes?: boolean }[] };
};

function fakeRequests(answer: "allowing" | "not-allowing" | "pending" = "pending") {
  const opened: Opened[] = [];
  const withdrawn: [RequestId, string][] = [];
  const requests = {
    open: async (raw: unknown) => {
      // The adapters build the raw request; the test reads it back in their shape.
      opened.push(raw as Opened);
      // Only `id` is read by the adapters.
      return ok({ id: idOf("request", "r-1") } as unknown as Request);
    },
    withdraw: async (id: RequestId, reason: string) => {
      withdrawn.push([id, reason]);
      return err(domainError("request-closed", "closed"));
    },
    get: async () => err(domainError("request-not-found", "nope")),
    stuckAnswer: async () => answer,
  };
  return { requests, opened, withdrawn };
}

describe("reviewRequestsOf", () => {
  test("Stuck answers map to continue, not-continue and pending", async () => {
    for (const [given, expected] of [
      ["allowing", "continue"],
      ["not-allowing", "not-continue"],
      ["pending", "pending"],
    ] as const) {
      const { requests } = fakeRequests(given);
      const adapter = reviewRequestsOf({ requests: () => requests, changes: changesOf(started()) });
      expect(await adapter.stuckAnswer(C, idOf("request", "r-1"))).toBe(expected);
    }
  });

  test("a Stuck request offers continue and stop with the change's phase as origin", async () => {
    const { requests, opened } = fakeRequests();
    const adapter = reviewRequestsOf({ requests: () => requests, changes: changesOf(started()) });
    await adapter.raiseStuck({ projectId: P, changeId: C, subject: "s", rounds: 3, key: "k" });
    expect(opened[0]).toMatchObject({
      kind: "stuck",
      origin: { phaseId: "review", phaseKind: "review", iteration: 2 },
      content: { options: [{ id: "continue" }, { id: "stop" }] },
      key: "k",
    });
  });
});

describe("findingDecisionsOf", () => {
  const req = {
    projectId: P,
    changeId: C,
    findingRef: "ref:finding/f-1@2",
    title: "Missing index",
    reason: "out of scope",
    consequences: { "fix-here": "a", "new-change": "b", shaping: "c", skip: "d" },
    key: "finding:f-1:decision:1",
  };

  test("opens a scope-decision citing the finding, asked by the main session", async () => {
    const { requests, opened } = fakeRequests();
    const changes = changesOf(started({ mainSession: MAIN }));
    const r = await findingDecisionsOf({ requests: () => requests, changes }).open(req);
    expect(r.ok).toBe(true);
    expect(opened[0]).toMatchObject({
      kind: "scope-decision",
      asker: MAIN,
      origin: { phaseId: "review", phaseKind: "review", iteration: 2 },
      content: {
        evidence: [
          { kind: "finding", id: "f-1", version: 2 },
          { kind: "change", id: C, version: 3 },
        ],
      },
      key: req.key,
    });
    expect(opened[0]?.content.options?.find((o) => o.id === "skip")?.requiresNotes).toBe(true);
  });

  test("without a main session the request has no asker", async () => {
    const { requests, opened } = fakeRequests();
    await findingDecisionsOf({ requests: () => requests, changes: changesOf(started()) }).open(req);
    expect(opened[0] !== undefined && "asker" in opened[0]).toBe(false);
  });

  test("a change that is not started is refused as invalid-request", async () => {
    const { requests, opened } = fakeRequests();
    const r = await findingDecisionsOf({
      requests: () => requests,
      changes: changesOf(undefined),
    }).open(req);
    expect(!r.ok && r.error.code).toBe("invalid-request");
    expect(opened).toEqual([]);
  });

  test("withdrawing a closed request is not an error", async () => {
    const { requests, withdrawn } = fakeRequests();
    const adapter = findingDecisionsOf({ requests: () => requests, changes: changesOf(started()) });
    await adapter.withdraw(idOf("request", "r-1"), "fixed");
    expect(withdrawn).toEqual([[idOf("request", "r-1"), "fixed"]]);
  });
});

describe("handoffInputsOf", () => {
  const handoffSetup = async () => {
    const store = await createTestStore({ modules: [inputsMigrations] });
    let queries = 0;
    const db = store.db.withPlugin({
      transformQuery: (args) => {
        queries += 1;
        return args.node;
      },
      transformResult: async (args) => args.result,
    });
    const queue = createInputQueue({
      db,
      repos: sqliteInputsRepositories,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      bus: new InMemoryEventBus(),
      logger: noopLogger,
      tracer: noopTracer,
    });
    const enqueue = async (key: string) => {
      const r = await queue.enqueue({
        projectId: P,
        sessionId: MAIN,
        class: "instruction",
        text: "t",
        idempotencyKey: key,
      });
      if (!r.ok) throw new Error(r.error.code);
    };
    return {
      store,
      queue,
      enqueue,
      queries: () => queries,
      reset: () => {
        queries = 0;
      },
    };
  };

  test("Context Input is found in one query", async () => {
    const s = await handoffSetup();
    try {
      for (let n = 1; n <= 20; n++) await s.enqueue(`k-${n}`);
      s.reset();
      expect(await handoffInputsOf(s.queue).contextDelivered(C)).toBe(false);
      expect(s.queries()).toBe(1);

      await s.enqueue(`change:${C}:context`);
      s.reset();
      expect(await handoffInputsOf(s.queue).contextDelivered(C)).toBe(true);
      expect(s.queries()).toBe(1);
    } finally {
      await s.store.dispose();
    }
  });
});

describe("followUpWorkOf", () => {
  const change = {
    projectId: P,
    name: "db-index",
    priority: "high",
    followUpOf: C,
    summary: "s",
    references: ["ref:finding/f-1@1"],
    key: "finding:f-1",
  };

  test("creates the change as the user, with its key, follow-up and context", async () => {
    const created: unknown[] = [];
    const work = followUpWorkOf({
      changes: () => ({
        create: async (input, actor) => {
          created.push([input, actor]);
          // Only `id` is read.
          return ok({ id: idOf("change", "c-2") } as unknown as Change);
        },
      }),
      shapings: () => {
        throw new Error("unused");
      },
    });
    const r = await work.createChange(change);
    expect(r.ok && r.value).toBe(idOf("change", "c-2"));
    expect(created).toEqual([
      [
        {
          projectId: P,
          base: "db-index",
          priority: "high",
          dependsOn: [],
          followUpOf: C,
          context: { summary: "s", references: ["ref:finding/f-1@1"], notes: [] },
          key: "finding:f-1",
        },
        "user",
      ],
    ]);
  });

  test("a refusal is invalid and a throw is unavailable", async () => {
    const refusing = followUpWorkOf({
      changes: () => ({ create: async () => err(domainError("invalid-change", "bad")) }),
      shapings: () => {
        throw new Error("down");
      },
    });
    const refused = await refusing.createChange(change);
    expect(!refused.ok && refused.error.code).toBe("invalid");
    const thrown = await refusing.openShaping({
      projectId: P,
      title: "T",
      ref: "ref:finding/f-1@1",
      content: "text",
      key: "finding:f-1",
    });
    expect(!thrown.ok && thrown.error.code).toBe("unavailable");
  });
});
