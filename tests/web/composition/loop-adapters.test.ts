import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Change, TimelineStep } from "@livespec/changes";
import { domainError, err, idOf, ok, type ModelRef, type SessionId } from "@livespec/contracts";
import { InMemoryGit } from "@livespec/contracts/fakes";
import { requirement } from "@livespec/durable-docs/testing";
import type { LoopOpenRequest } from "@livespec/fix-loop";
import type { SubagentPolicy } from "@livespec/packs";
import { InMemoryPackRepository } from "@livespec/packs/fakes";
import type { Project } from "@livespec/projects";
import { changePath, unitPath } from "@livespec/repo-git";
import type { RoundView } from "@livespec/reviews";
import { findingOf, roundOf } from "@livespec/reviews/testing";
import type { NewSession } from "@livespec/session-pool";
import { inMemorySessionRepository } from "@livespec/session-pool/fakes";
import type { SessionPool } from "@livespec/session-pool/server";
import { bunSkillCodec, createMaterialiser } from "@livespec/skills/server";
import { file, skillMd } from "@livespec/skills/testing";
import type { Receipt, Unit, UnitsView, UnitView } from "@livespec/units";
import { loopGitOf } from "../../../apps/web/src/lib/server/composition/loop-git.ts";
import { loopPackOf } from "../../../apps/web/src/lib/server/composition/loop-pack.ts";
import { loopReviewsOf } from "../../../apps/web/src/lib/server/composition/loop-reviews.ts";
import {
  loopSessionsOf,
  type LoopSessionsDeps,
} from "../../../apps/web/src/lib/server/composition/loop-sessions.ts";
import {
  loopChangesOf,
  loopUnitsOf,
  type LoopUnitsDeps,
} from "../../../apps/web/src/lib/server/composition/loop-units.ts";

const P = idOf("project", "p-1");
const C = idOf("change", "c-1");
const MAIN = idOf("session", "main-1");
const REF = { root: "/r", owner: "acme", repo: "api", change: "per-ip-cap" };
const refs = async () => ({ projectId: P, ref: REF });
const noRefs = async () => undefined;
const at = (s: number) => new Date(Date.UTC(2026, 11, 20, 0, 0, s));
const unused = (): never => {
  throw new Error("unused");
};

type State = Change["state"];
const STARTED: Extract<State, { stage: "started" }> = {
  stage: "started",
  pin: { packId: "pk", versionId: "pv", number: 1 },
  phase: { phaseId: "review", kind: "review", iteration: 2 },
  paused: false,
  mainSessionOpened: true,
  startedAt: at(0),
  changeIterations: 0,
  leftPlan: true,
  phaseIterations: {},
};
const changeOf = (state: State = STARTED): Change => ({
  id: C,
  projectId: P,
  name: "per-ip-cap",
  createdAt: at(0),
  priority: "normal",
  dependsOn: [],
  context: { summary: "", references: [], notes: [] },
  state,
  version: 1,
});
const changesOf = (change: Change | undefined, steps: readonly TimelineStep[] = []) => ({
  get: async () => change,
  timeline: async () => steps,
});
const mains = { current: async () => MAIN };
const step = (seq: number, kind: TimelineStep["kind"]): TimelineStep => ({
  changeId: C,
  seq,
  kind,
  at: at(seq),
  actor: "user",
});

describe("loopChangesOf", () => {
  test("a started change with its latest interrupt and main session", async () => {
    const steps = [step(1, "interrupted"), step(2, "interrupted"), step(3, "resumed")];
    expect(await loopChangesOf(changesOf(changeOf(), steps), mains).get(C)).toEqual({
      id: C,
      projectId: P,
      name: "per-ip-cap",
      stage: "started",
      paused: false,
      phase: { id: "review", kind: "review", iteration: 2 },
      lastInterruptAt: at(2),
      mainSession: MAIN,
    });
  });

  test("not started, closed and unknown changes have no phase", async () => {
    const base = { id: C, projectId: P, name: "per-ip-cap", paused: false };
    expect(
      await loopChangesOf(changesOf(changeOf({ stage: "not-started" })), mains).get(C),
    ).toEqual({
      ...base,
      stage: "not-started",
    });
    const closed = { stage: "closed", outcome: { kind: "abandoned" }, closedAt: at(1) } as const;
    expect(await loopChangesOf(changesOf(changeOf(closed)), mains).get(C)).toEqual({
      ...base,
      stage: "closed",
    });
    expect(await loopChangesOf(changesOf(undefined), mains).get(C)).toBeUndefined();
  });
});

const unitOf = (name: string, patch: Partial<Unit> = {}): Unit => ({
  id: idOf("unit", `u-${name}`),
  changeId: C,
  name,
  version: 1,
  position: 0,
  contract: { covers: [], scenarios: [], files: [], depends: [], verify: "bun test" },
  classification: { difficulty: "low", tags: [], buildMode: "inline", buildModeBy: "rules" },
  digest: `d-${name}`,
  dropped: false,
  budgetFrom: 0,
  ...patch,
});
const PLAN = {
  changeId: C,
  projectId: P,
  changeName: "per-ip-cap",
  version: 1,
  revision: 1,
  revisedAt: new Date(0),
};
const CAP = idOf("doc", "cap-a");
const REQ = idOf("doc", "req-a");
const OTHER = idOf("doc", "req-b");
// oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
const scenario = (name: string) => ({ name, when: ["a", "b"], then: ["c"] });
const FORM = unitOf("form", {
  position: 1,
  budgetFrom: 2,
  contract: {
    covers: [REQ],
    scenarios: [{ requirementId: REQ, name: "Over cap" }],
    files: ["src/form.ts"],
    depends: ["api"],
    verify: "bun test form",
  },
  classification: {
    difficulty: "high",
    tags: ["frontend"],
    buildMode: "subagent",
    buildModeBy: "user",
  },
});
const viewOf = (unit: typeof FORM, patch: Partial<UnitView>): UnitView => ({
  ...unit,
  status: "ready",
  reasons: [],
  round: 0,
  budget: 5,
  receipts: [],
  baseRun: { state: "missing" },
  ...patch,
});
const FINISH: Receipt = {
  unitId: FORM.id,
  digest: FORM.digest,
  outcome: "red",
  actor: "application",
  at: at(0),
  seq: 4,
  kind: "finish",
  round: 1,
  sha: "h1",
  run: { outcome: "green", exitCode: 0, outputTail: "ok" },
  merge: { sha: "m1", skipped: true },
  changeRun: { outcome: "cannot-run", reason: "timeout", outputTail: "" },
  sessionId: MAIN,
};
const LOOP_FINISH = {
  seq: 4,
  kind: "finish",
  digest: FORM.digest,
  sha: "h1",
  round: 1,
  outcome: "red",
  run: { outcome: "green", outputTail: "ok" },
  merge: { sha: "m1" },
  changeRun: { outcome: "cannot-run", reason: "timeout", outputTail: "" },
  sessionId: MAIN,
} as const;

function unitsDeps(over: Partial<LoopUnitsDeps> = {}): LoopUnitsDeps {
  const view: UnitsView = {
    plan: PLAN,
    budget: 5,
    units: [
      viewOf(unitOf("api"), { status: "done", round: 1 }),
      viewOf(FORM, { round: 1, receipts: [FINISH] }),
    ],
    coverage: [],
    gaps: [],
  };
  return {
    refs,
    units: () => ({ listUnits: async () => view, start: unused, finish: unused }),
    docs: () => ({
      preview: async () => [
        requirement({
          id: REQ,
          capabilityId: CAP,
          name: "Per-IP cap",
          text: "It SHALL cap.",
          scenarios: [scenario("Under cap"), scenario("Over cap")],
        }),
        requirement({ id: OTHER, capabilityId: CAP, name: "Other" }),
      ],
    }),
    workspace: () => ({ openUnit: unused }),
    git: { status: unused },
    ...over,
  };
}

describe("loopUnitsOf", () => {
  test("a unit with its covered requirements, receipts and dependencies", async () => {
    const [api, form] = await loopUnitsOf(unitsDeps()).ofChange(C);
    expect(api).toMatchObject({ name: "api", status: "done", depsDone: true, requirements: [] });
    expect(form).toEqual({
      id: FORM.id,
      name: "form",
      position: 1,
      digest: FORM.digest,
      dropped: false,
      buildMode: "subagent",
      difficulty: "high",
      tags: ["frontend"],
      files: ["src/form.ts"],
      verify: "bun test form",
      requirements: [
        {
          name: "Per-IP cap",
          text: "It SHALL cap.",
          scenarios: [{ name: "Over cap", text: "WHEN a\nWHEN b\nTHEN c" }],
        },
      ],
      status: "ready",
      depsDone: true,
      roundsUsed: 1,
      budget: 5,
      budgetFrom: 2,
      receipts: [LOOP_FINISH],
    });
  });

  test("a dependency that is not done or is unknown", async () => {
    const units = (first: UnitView[]) => () => ({
      listUnits: async (): Promise<UnitsView> => ({
        plan: PLAN,
        budget: 5,
        units: [...first, viewOf(FORM, {})],
        coverage: [],
        gaps: [],
      }),
      start: unused,
      finish: unused,
    });
    for (const first of [[], [viewOf(unitOf("api"), { status: "reopened" })]]) {
      const found = await loopUnitsOf(unitsDeps({ units: units(first) })).ofChange(C);
      expect(found.at(-1)?.depsDone).toBe(false);
    }
  });

  test("a change without a plan has no units and reads no docs", async () => {
    const empty = { plan: undefined, budget: 5, units: [], coverage: [], gaps: [] };
    const units = () => ({ listUnits: async () => empty, start: unused, finish: unused });
    const docs = () => ({ preview: unused });
    expect(await loopUnitsOf(unitsDeps({ units, docs })).ofChange(C)).toEqual([]);
  });

  test("start and finish pass the signal and the session, and keep the refusal", async () => {
    const calls: unknown[] = [];
    const refusal = domainError("missing-trailer", "commit 9f3e2a1 has no trailer");
    const loop = loopUnitsOf(
      unitsDeps({
        units: () => ({
          listUnits: unused,
          start: async (...args) => {
            calls.push(args);
            return ok(FINISH);
          },
          finish: async (...args) => {
            calls.push(args);
            return err(refusal);
          },
        }),
      }),
    );
    const { signal } = new AbortController();
    expect(await loop.start(FORM.id, { signal })).toEqual(ok(LOOP_FINISH));
    expect(await loop.finish(FORM.id, { sessionId: MAIN, signal })).toEqual(err(refusal));
    expect(calls).toEqual([
      [FORM.id, { signal }],
      [FORM.id, { sessionId: MAIN, signal }],
    ]);
  });

  test("the unit worktree is opened and its state read", async () => {
    const dirs: string[] = [];
    const opened = { path: unitPath({ ...REF, unit: "form" }), branch: "b", head: "h" };
    const loop = loopUnitsOf(
      unitsDeps({
        workspace: () => ({ openUnit: async () => ok(opened) }),
        git: {
          status: async (dir) => {
            dirs.push(dir);
            return ok({ branch: "b", head: "h", clean: false, changed: ["x"] });
          },
        },
      }),
    );
    expect(await loop.worktree(C, "form")).toEqual(ok({ path: opened.path, clean: false }));
    expect(dirs).toEqual([opened.path]);
  });

  test("an unknown change, a refused worktree and a failing status are workspace-failed", async () => {
    const path = "/w";
    const openUnit = async () => ok({ path, branch: "b", head: "h" });
    const failing: Partial<LoopUnitsDeps>[] = [
      { refs: noRefs },
      { workspace: () => ({ openUnit: async () => err(domainError("failed", "no")) }) },
      {
        workspace: () => ({ openUnit }),
        git: { status: async () => err(domainError("failed", "no")) },
      },
    ];
    for (const over of failing) {
      const refused = await loopUnitsOf(unitsDeps(over)).worktree(C, "form");
      expect(!refused.ok && refused.error.code).toBe("workspace-failed");
    }
  });
});

describe("loopReviewsOf", () => {
  const S1 = idOf("session", "v-1");
  const S2 = idOf("session", "v-2");
  const unitId = idOf("unit", "u-1");
  const verdict = (sessionId: SessionId, v: "confirmed" | "refuted") => ({
    verdict: v,
    reason: "r",
    sessionId,
    at: at(1).toISOString(),
  });
  const service = (rounds: readonly RoundView[]) => ({
    listFindings: async () => rounds,
    openRound: unused,
    cancelRound: unused,
  });

  test("rounds with their findings, verdicts oldest first", async () => {
    const round = roundOf("r1", {
      persona: "security",
      subject: { kind: "unit", unitId },
      state: "completed",
    });
    const open = findingOf("f1", round, { route: { kind: "reopen-unit", unitId } });
    const closed = findingOf("f2", round, {
      location: { kind: "reference", ref: "ref:requirement/r-1" },
      disposition: {
        kind: "rejected",
        reason: "not reachable",
        by: "agent",
        at: at(1).toISOString(),
      },
    });
    // `listFindings` gives the verdicts latest first.
    const verdicts = [verdict(S2, "refuted"), verdict(S1, "confirmed")];
    const findings = [
      { ...open, verdicts, disputed: true },
      { ...closed, disputed: false },
    ];
    const reviews = loopReviewsOf(() => service([{ ...round, findings }]));
    expect(await reviews.ofChange(C)).toEqual([
      {
        id: round.id,
        phaseId: round.phaseId,
        subject: { kind: "unit", unitId },
        persona: "security",
        number: 1,
        reviewerSession: round.reviewerSession,
        headSha: "abc123",
        state: "completed",
        findings: [
          {
            id: open.id,
            title: "Finding f1",
            severity: "major",
            location: "src/a.ts:3",
            evidence: "it breaks",
            fix: "fix it",
            unitId,
            open: true,
            verdicts: [
              { sessionId: S1, verdict: "confirmed" },
              { sessionId: S2, verdict: "refuted" },
            ],
          },
          {
            id: closed.id,
            title: "Finding f2",
            severity: "major",
            location: "ref:requirement/r-1",
            evidence: "it breaks",
            fix: "fix it",
            open: false,
            disposition: "rejected: not reachable",
            verdicts: [],
          },
        ],
      },
    ]);
  });

  test("opening keeps the refusal with its details", async () => {
    const asked: unknown[] = [];
    const refusal = domainError("previous-round-open-findings", "no", { findingIds: ["f1"] });
    const answers = [ok(roundOf("r1")), err(refusal)];
    const reviews = loopReviewsOf(() => ({
      ...service([]),
      openRound: async (input) => {
        asked.push(input);
        return answers.shift() ?? unused();
      },
    }));
    const request = { changeId: C, subject: { kind: "change" }, reviewerSession: S1 } as const;
    const opened = await reviews.openRound(request);
    expect(opened).toMatchObject({ ok: true, value: { number: 1, state: "open", findings: [] } });
    expect(await reviews.openRound({ ...request, persona: "ui" })).toEqual(err(refusal));
    expect(asked).toEqual([request, { ...request, persona: "ui" }]);
  });

  test("cancelling a round that is not open is done", async () => {
    const asked: unknown[] = [];
    const reviews = loopReviewsOf(() => ({
      ...service([]),
      cancelRound: async (...args) => {
        asked.push(args);
        return err(domainError("round-not-open", "no"));
      },
    }));
    const id = idOf("review", "r1");
    expect(await reviews.cancelRound(id, "stopped")).toBeUndefined();
    expect(asked).toEqual([[id, "stopped"]]);
  });
});

const MODEL: ModelRef = { agentId: idOf("agent", "pi"), modelId: "m-1" };
const TASK = "unit:u-1:s-1";
const session = (id: string, over: Partial<NewSession> = {}): NewSession => ({
  id: idOf("session", id),
  projectId: P,
  subject: { kind: "change", id: C },
  role: "implementer",
  generation: null,
  taskId: TASK,
  cwd: "/w",
  work: { kind: "scout" },
  phaseKind: null,
  pack: null,
  priority: "normal",
  paused: false,
  createdAt: at(1),
  ...over,
});

const refusingPool = (): LoopSessionsDeps["pool"] => () => ({
  open: unused,
  enqueue: unused,
  close: unused,
  rest: unused,
  reattach: unused,
  setFixRoundEffort: unused,
  isQuiet: unused,
  recovered: unused,
});

function sessionsOf(over: Partial<LoopSessionsDeps> = {}) {
  const repo = inMemorySessionRepository();
  const deps: LoopSessionsDeps = {
    repo,
    changes: changesOf(changeOf()),
    mains,
    models: () => ({
      listModels: async () => [
        {
          ref: MODEL,
          enabled: true,
          available: true,
          thinkingLevels: [],
          tier: "broad",
          cost: {},
        },
      ],
    }),
    pool: refusingPool(),
    signal: new AbortController().signal,
    ...over,
  };
  return { repo, sessions: loopSessionsOf(deps) };
}

describe("loopSessionsOf reads", () => {
  test("the sessions of a task, oldest first, with tier, and never through the pool", async () => {
    const { repo, sessions } = sessionsOf();
    await repo.insert(session("s-2", { createdAt: at(2) }));
    await repo.insert(session("s-1"));
    await repo.insert(session("other", { taskId: "unit:u-2:s-9" }));
    const id = idOf("session", "s-1");
    await repo.setLaunch(id, {
      agentId: MODEL.agentId,
      modelId: MODEL.modelId,
      effort: "high",
      agentSessionId: "a",
      decisionId: null,
    });
    await repo.setState(id, "closed", { endReason: "interrupted" });
    expect(await sessions.ofTask(C, TASK)).toEqual([
      {
        id,
        state: "closed",
        model: MODEL,
        tier: "broad",
        effort: "high",
        endReason: "interrupted",
      },
      { id: idOf("session", "s-2"), state: "pending" },
    ]);
    expect(await sessions.taskOf(id)).toBe(TASK);
    expect(await sessions.taskOf(idOf("session", "nope"))).toBeUndefined();
  });

  test("the model of the change's main session", async () => {
    const { repo, sessions } = sessionsOf();
    expect(await sessions.mainModel(C)).toBeUndefined();
    await repo.insert(session("main-1", { role: "main" }));
    expect(await sessions.mainModel(C)).toBeUndefined();
    await repo.setLaunch(MAIN, {
      agentId: MODEL.agentId,
      modelId: MODEL.modelId,
      effort: "high",
      agentSessionId: "a",
      decisionId: null,
    });
    expect(await sessions.mainModel(C)).toEqual(MODEL);
    const unstarted = sessionsOf({ changes: changesOf(changeOf({ stage: "not-started" })) });
    expect(await unstarted.sessions.mainModel(C)).toBeUndefined();
  });
});

describe("loopSessionsOf commands", () => {
  const S = idOf("session", "s-1");
  function withPool(over: Partial<ReturnType<LoopSessionsDeps["pool"]>>) {
    return sessionsOf({ pool: () => ({ ...refusingPool()(), ...over }) }).sessions;
  }

  test("a request opens a session of the change", async () => {
    const asked: Parameters<SessionPool["open"]>[0][] = [];
    const sessions = withPool({
      open: async (r) => {
        asked.push(r);
        return ok(S);
      },
    });
    const request: LoopOpenRequest = {
      id: S,
      taskId: TASK,
      projectId: P,
      changeId: C,
      role: "implementer",
      cwd: "/w",
      work: { kind: "implementer", difficulty: "low", tags: [], files: [], fixRound: 4 },
      brief: { kind: "scout" },
      phaseKind: "build",
      pack: { versionId: "pv", phaseId: "build" },
      unitId: idOf("unit", "u-1"),
      attempt: 5,
      triedModels: [MODEL],
      pin: { model: MODEL, effort: "high" },
    };
    expect(await sessions.open(request)).toEqual(ok(S));
    const { changeId: _changeId, ...rest } = request;
    expect(asked).toEqual([{ ...rest, subject: { kind: "change", id: C } }]);
  });

  test("an Input is delivered in the background under its key", async () => {
    const asked: unknown[] = [];
    const sessions = withPool({
      enqueue: async (...args) => {
        asked.push(args);
        return err(domainError("session-not-found", "no"));
      },
    });
    const input = { projectId: P, class: "signal", text: "t", key: "k" } as const;
    const sent = await sessions.enqueue(S, input);
    expect(!sent.ok && sent.error.code).toBe("session-not-found");
    expect(asked).toEqual([
      [
        S,
        { projectId: P, class: "signal", text: "t", idempotencyKey: "k" },
        undefined,
        { delivery: "background" },
      ],
    ]);
  });

  test("rest answers busy for a busy session only; closing an unknown one is done", async () => {
    const answers = [
      ok(undefined),
      err(domainError("session-busy", "b")),
      err(domainError("session-not-found", "n")),
    ];
    const sessions = withPool({
      rest: async () => answers.shift() ?? unused(),
      close: async () => err(domainError("session-not-found", "n")),
    });
    expect([await sessions.rest(S), await sessions.rest(S), await sessions.rest(S)]).toEqual([
      "done",
      "busy",
      "done",
    ]);
    expect(await sessions.close(S)).toBeUndefined();
  });
});

describe("loopSessionsOf after the disposal of the loop", () => {
  const S = idOf("session", "s-1");
  const never = () => new Promise<never>(() => undefined);

  test("no call waits for a session's chain, and none answers that work was done", async () => {
    const stop = new AbortController();
    const pool = () => ({
      ...refusingPool()(),
      rest: never,
      reattach: never,
      setFixRoundEffort: never,
      isQuiet: never,
    });
    const { sessions } = sessionsOf({ pool, signal: stop.signal });
    const waits = Promise.allSettled([
      sessions.isQuiet(S),
      sessions.rest(S),
      sessions.reattach(S),
      sessions.setFixRoundEffort(S, 5),
    ]);
    stop.abort();
    expect((await waits).map((w) => (w.status === "fulfilled" ? w.value : "threw"))).toEqual([
      false,
      "busy",
      "threw",
      "threw",
    ]);
    expect(await sessions.isQuiet(S)).toBe(false);
  });
});

const PROJECT: Project = {
  id: P,
  repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
  integrationBranch: "develop",
  clonePath: "/r/acme/api",
  createdAt: at(0),
  settings: {
    version: 1,
    value: {
      connection: "conn",
      orchestratorModel: MODEL,
      mode: "standard",
      frontier: false,
      emptyTier: "up",
      planGate: "always",
      dependencyBlock: "start",
      specConcurrency: "lock",
      workflowPack: "agent-skills",
      writableFolders: [],
    },
  },
};

describe("loopGitOf", () => {
  const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
    if (!r.ok) throw new Error(r.error.code);
    return r.value;
  };

  /** `develop` moved on and was merged into the change branch. */
  async function history() {
    const git = new InMemoryGit();
    git.createRemote("https://x.test/r.git", { "a.ts": "1" });
    const clone = PROJECT.clonePath;
    must(await git.clone("https://x.test/r.git", clone));
    const develop = "/r/develop";
    must(await git.addWorktree(clone, { path: develop, branch: "develop", from: "HEAD" }));
    const dir = changePath(REF);
    must(
      await git.addWorktree(clone, { path: dir, branch: "livespec/per-ip-cap", from: "develop" }),
    );
    await git.writeFile(develop, "b.ts", "2\n");
    const merged = must(await git.commitAll(develop, { message: "upstream" })).sha;
    must(await git.merge(dir, "develop", { message: "sync" }));
    await git.writeFile(dir, "c.ts", "3\n4\n");
    const head = must(await git.commitAll(dir, { message: "work" })).sha;
    await git.writeFile(develop, "d.ts", "5\n");
    must(await git.commitAll(develop, { message: "later upstream" }));
    return { git, merged, head };
  }

  test("the review base is the merge base with the integration branch", async () => {
    const { git, merged, head } = await history();
    const loop = loopGitOf({ refs, projects: () => ({ get: async () => ok(PROJECT) }), git });
    expect(await loop.changeWorktree(C)).toBe(changePath(REF));
    expect(await loop.head(C)).toBe(head);
    expect(await loop.reviewBase(C, head)).toBe(merged);
    expect(await loop.diffStat(C, merged, head)).toEqual({ files: 1, lines: 2 });
  });

  test("every failure throws", async () => {
    const { git, head } = await history();
    const projects = () => ({ get: async () => ok(PROJECT) });
    const unknown = loopGitOf({ refs: noRefs, projects, git });
    await expect(unknown.changeWorktree(C)).rejects.toThrow("no worktree");
    await expect(unknown.head(C)).rejects.toThrow("no worktree");
    const loop = loopGitOf({ refs, projects, git });
    await expect(loop.reviewBase(C, "nope")).rejects.toThrow("not-found");
    await expect(loop.diffStat(C, "nope", head)).rejects.toThrow("not-found");
    const missing = async () => err(domainError("project-not-found", "no"));
    const orphan = loopGitOf({ refs, projects: () => ({ get: missing }), git });
    await expect(orphan.reviewBase(C, head)).rejects.toThrow("project-not-found");
  });
});

describe("loopPackOf", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "livespec-loop-pack-"));
  });
  afterEach(async () => {
    // The materialiser leaves read-only trees.
    await Bun.spawn(["chmod", "-R", "u+w", dir]).exited;
    await rm(dir, { recursive: true, force: true });
  });

  const skill = (name: string) => ({
    name,
    description: name,
    files: [file("SKILL.md", skillMd(name))],
  });
  const reviewer = (skills: readonly string[], when?: readonly string[]): SubagentPolicy => ({
    role: "reviewer",
    mode: "auto",
    skills,
    ...(when ? { when } : {}),
  });

  async function packOf(subagents: readonly SubagentPolicy[], change = changeOf()) {
    const packs = new InMemoryPackRepository();
    await packs.insertPack({ id: "pk", name: "loop", source: { kind: "folder", path: "/x" } });
    await packs.insertVersion({
      id: "pv",
      packId: "pk",
      number: 1,
      sourceRevision: "r",
      contentHash: "h",
      manifest: {
        name: "loop",
        phases: [
          {
            id: "review",
            kind: "review",
            gate: "self",
            checks: ["review-clean"],
            skills: {},
            subagents,
            fragments: { reviewer: "note" },
          },
        ],
        loops: {},
        limits: {},
      },
      skills: ["quality", "security", "speed", "build"].map(skill),
      installedAt: at(0),
    });
    return loopPackOf({
      changes: changesOf(change),
      packs,
      materialiser: createMaterialiser(dir),
      codec: bunSkillCodec,
    });
  }

  const POLICIES = [
    reviewer(["security"], ["tags:security"]),
    reviewer(["quality", "ghost"], ["units>=3"]),
    reviewer(["speed"], ["tags:perf", "tags:ui"]),
    { role: "implementer", mode: "auto", skills: ["build"] },
    { role: "verifier", mode: "always" },
  ] satisfies SubagentPolicy[];

  test("the reviewer policy of the persona gives the skills", async () => {
    const pack = await packOf(POLICIES);
    const names = async (...args: Parameters<typeof pack.context>) =>
      (await pack.context(...args))?.skills.map((s) => s.name);
    expect(await names(C, "reviewer")).toEqual(["quality"]);
    expect(await names(C, "reviewer", "security")).toEqual(["security"]);
    expect(await names(C, "reviewer", "performance")).toEqual(["speed"]);
    expect(await names(C, "reviewer", "ui")).toEqual(["speed"]);
    expect(await names(C, "implementer")).toEqual(["build"]);
    expect(await names(C, "verifier")).toEqual([]);
  });

  test("a persona without its own policy gets the one without a tag condition", async () => {
    const pack = await packOf([reviewer(["quality"])]);
    const context = await pack.context(C, "reviewer", "security");
    expect(context?.skills.map((s) => s.name)).toEqual(["quality"]);
  });

  test("the context names the phase, the pack and a materialised path", async () => {
    const pack = await packOf(POLICIES);
    const context = await pack.context(C, "reviewer");
    expect(context).toMatchObject({
      phase: {
        id: "review",
        kind: "review",
        gate: "self",
        checks: ["review-clean"],
        fragments: { reviewer: "note" },
      },
      iteration: 2,
      packRepo: "local/loop",
      role: "reviewer",
      skills: [{ name: "quality", required: true }],
    });
    const path = context?.skills[0]?.path ?? "";
    expect(path.startsWith(`${dir}/v/`)).toBe(true);
    expect(await Bun.file(join(path, "SKILL.md")).exists()).toBe(true);
  });

  test("the pin of a started change; nothing for any other", async () => {
    expect(await (await packOf(POLICIES)).pin(C)).toEqual({ versionId: "pv", phaseId: "review" });
    const unstarted = await packOf(POLICIES, changeOf({ stage: "not-started" }));
    expect(await unstarted.pin(C)).toBeUndefined();
    expect(await unstarted.context(C, "reviewer")).toBeUndefined();
    const gone = { ...STARTED, pin: { packId: "pk", versionId: "nope", number: 1 } };
    expect(await (await packOf(POLICIES, changeOf(gone))).context(C, "reviewer")).toBeUndefined();
  });
});
