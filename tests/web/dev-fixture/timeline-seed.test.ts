import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import { idOf } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import type { Scope } from "@livespec/di";
import { sqliteFixLoopRepository } from "@livespec/fix-loop";
import { attemptOf, buildOf, reviewOf } from "@livespec/fix-loop/testing";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import type { ItemView } from "../../../apps/web/src/lib/features/dialogs/domain.ts";
import {
  TIMELINE_SCENARIOS,
  type TimelineScenario,
} from "../../../apps/web/src/lib/features/dev-fixture/schemas/timeline-seed.ts";
import { seedBoardScenario } from "../../../apps/web/src/lib/features/dev-fixture/server/board-seed.ts";
import { boardSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/board-seed-ports.ts";
import { until } from "../../../apps/web/src/lib/features/dev-fixture/server/bounded-wait.ts";
import { resetFixtureState } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts";
import {
  devFixtureAdapters,
  fixtureHandles,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";
import {
  driveChangeOn,
  driveSessionOn,
  driveShapingOn,
} from "../../../apps/web/src/lib/features/dev-fixture/server/timeline-drive.ts";
import {
  seedTimelineScenario,
  type SeededTimeline,
} from "../../../apps/web/src/lib/features/dev-fixture/server/timeline-seed.ts";
import { timelineSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/timeline-seed-ports.ts";
import {
  timelineStepId,
  type ChangeBody,
  type RelatedGroup,
  type RowDetail,
  type SessionBody,
  type ShapingBody,
  type TimelineRef,
  type TimelineRow,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";
import {
  resetAppScopeForTest,
  setDevComposer,
} from "../../../apps/web/src/lib/server/composition/app-scope.ts";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  BoardToken,
  McpOriginToken,
  StoreToken,
  TimelineActionsToken,
  TimelinesToken,
  UsageReportsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

let dir = "";
let app: Scope;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-timeline-seed-"));
  const {
    forge,
    forgeFactories,
    git,
    clock,
    environment,
    modelRegistry,
    wrapProjects,
    holderSources,
    referenceSources,
    ...ui
  } = devFixtureAdapters({ LIVESPEC_DEV_FIXTURE: "1", LIVESPEC_DATA_DIR: dir });
  const input = { argv: [], env: {}, platform: process.platform, home: "/home/u" };
  app = await composeApp(
    testAppConfig({ dataDir: dir, storage: { databasePath: join(dir, "livespec.db") } }),
    {
      input,
      home: input.home,
      env: {},
      keychain: new InMemoryKeychain(),
      ui,
      forge: forge!,
      forgeFactories: forgeFactories!,
      git: git!,
      clock: clock!,
      environment: environment!,
      modelRegistry: modelRegistry!,
      wrapProjects: wrapProjects!,
      holderSources: holderSources!,
      referenceSources: referenceSources!,
    },
  );
  setDevComposer(async () => app);
  // what the first request of the dev server does
  app.resolve(McpOriginToken).set("http://127.0.0.1:4399");
});
afterAll(async () => {
  resetAppScopeForTest();
  await app.dispose();
  await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
  await rm(dir, { recursive: true, force: true });
});
beforeEach(() => resetFixtureState(app, fixtureHandles()));

const ports = () => timelineSeedPorts(app, fixtureHandles());
const seed = (scenario: TimelineScenario) => seedTimelineScenario(ports(), scenario);
const timelines = () => app.resolve(TimelinesToken);

function idIn(seeded: SeededTimeline, name: string): string {
  const id = seeded.ids[name];
  if (id === undefined) throw new Error(`no id ${name} in ${Object.keys(seeded.ids).join(", ")}`);
  return id;
}

type Bodies = {
  change: ChangeBody;
  shaping: ShapingBody;
  session: SessionBody;
  "timeline-step": RowDetail;
};

async function bodyOf<K extends keyof Bodies>(kind: K, id: string): Promise<Bodies[K]> {
  const item: ItemView | null =
    kind === "timeline-step" ? await timelines().detail(id) : await timelines().item({ kind, id });
  if (item === null) throw new Error(`no ${kind} ${id}`);
  return item.body as Bodies[K];
}

async function viewOf(ref: TimelineRef) {
  const view = await timelines().timeline(ref);
  if (!view.ok) throw new Error(view.error.message);
  return view.value;
}

function rowOf(rows: readonly TimelineRow[], title: string): TimelineRow {
  const row = rows.find((r) => r.title === title);
  if (row === undefined) throw new Error(`no row ${title} in ${rows.map((r) => r.title).join()}`);
  return row;
}

const itemsOf = (groups: readonly RelatedGroup[], label: string) =>
  (groups.find((g) => g.label === label)?.items ?? []).map((i) =>
    i.kind === "dialog" ? `${i.title}: ${i.state}` : i.label,
  );

/** Everything the dialogs of the seeded items read, with ids and times made comparable. */
async function snapshot(seeded: SeededTimeline): Promise<string> {
  const views: unknown[] = [];
  for (const [name, id] of Object.entries(seeded.ids)) {
    for (const kind of ["change", "shaping", "session"] as const) {
      const item = await timelines().item({ kind, id });
      if (item === null) continue;
      views.push({ name, title: item.title, body: item.body });
      if (kind !== "session") views.push((await viewOf({ kind, id })).rows);
      else views.push(await timelines().inputs(id), await timelines().activity(id));
    }
  }
  const numbers = new Map<string, number>();
  return JSON.stringify(views)
    .replaceAll(/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f-]{21}/g, (id) => {
      const n = numbers.get(id) ?? numbers.size;
      numbers.set(id, n);
      return `id-${n}`;
    })
    .replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time")
    .replaceAll(/"version":\d+/g, '"version":0');
}

describe("seedTimeline", () => {
  test.each([...TIMELINE_SCENARIOS])(
    "%s: seeding again after a reset gives the same view",
    async (scenario) => {
      const first = await seed(scenario);
      const before = await snapshot(first);
      await resetFixtureState(app, fixtureHandles());
      const second = await seed(scenario);
      expect(Object.keys(second.ids)).toEqual(Object.keys(first.ids));
      expect(await snapshot(second)).toBe(before);
    },
  );

  test("a second seed without a reset is refused", async () => {
    await seed("idle");
    let refusal = "";
    await seed("paused").catch((error: unknown) => {
      refusal = String(error);
    });
    expect(refusal).toContain("resetFixture");
  });

  test.each(["starting", "idle", "running"] as const)(
    "a stored %s session of someone else refuses the seed and stays as it is",
    async (state) => {
      const { sessions } = ports();
      const id = idOf("session", "foreign");
      await sessions.insert({
        id,
        projectId: idOf("project", "p-own"),
        subject: { kind: "change", id: idOf("change", "c-own") },
        role: "main",
        generation: 1,
        taskId: "own",
        cwd: "/own",
        work: { kind: "main", phase: "build", areas: [], ui: false },
        phaseKind: "build",
        pack: null,
        priority: "normal",
        paused: false,
        createdAt: new Date(0),
      });
      await sessions.setState(id, state);
      const refusal = await seed("idle").then(
        () => "",
        (error: unknown) => String(error),
      );
      expect(refusal).toContain("sessions the fixture did not create");
      expect((await sessions.find(id))?.state).toBe(state);
      const agents = await app.resolve(StoreToken).selectFrom("pool_agents").selectAll().execute();
      expect(agents).toEqual([]);
    },
  );

  test("running", async () => {
    const seeded = await seed("running");
    const change = await bodyOf("change", idIn(seeded, "per-ip-cap"));
    expect(change.status).toBe("waiting-for-you");
    expect(change.actions).toEqual(["pause", "interrupt", "new-session"]);
    expect(itemsOf(change.groups, "Requests").map((r) => r.split(": ").at(-1))).toEqual([
      "open",
      "withdrawn",
      "answered",
      "answered",
    ]);
    expect(itemsOf(change.groups, "Origin")).toEqual(["Rate limits: approved", "#12"]);
    expect(itemsOf(change.groups, "Sessions").toSorted()).toEqual([
      "implementer · client-ip: running",
      "main: running",
      "scout · Survey the rate limiter: running",
    ]);
    const dependencies = change.groups.find((g) => g.label === "Dependencies")?.items;
    expect(dependencies?.map((d) => [d.kind === "dialog" && d.title, d.note])).toEqual([
      ["socket-address", "This change depends on it"],
      ["audit-log", "Depends on this change"],
    ]);

    const { rows, expected } = await viewOf({ kind: "change", id: idIn(seeded, "per-ip-cap") });
    expect(expected.map((e) => e.label)).toEqual(["Review", "Ship"]);
    const gate = rowOf(rowOf(rows, "Define").children, "Define gate");
    expect([gate.note, gate.actor]).toEqual(["Approve", "you"]);
    expect(rowOf(rows, "Build").waiting).toBe(true);

    const inputs = await timelines().inputs(idIn(seeded, "main"));
    if (!inputs.ok) throw new Error(inputs.error.message);
    const states = inputs.value.map((i) => i.state);
    expect(new Set(states)).toEqual(new Set(["acknowledged", "read", "queued"]));
    expect(states.filter((s) => s !== "read")).toEqual(["acknowledged", "queued"]);
    expect(inputs.value[0]?.ackLine).toBe("Capping per IP");
  });

  test("running costs 3 USD, all priced", async () => {
    const seeded = await seed("running");
    const now = fixtureHandles().clock.now().getTime();
    const costs = await app.resolve(UsageReportsToken).costs({
      changeId: idOf("change", idIn(seeded, "per-ip-cap")),
      from: new Date(now - 86_400_000),
      to: new Date(now + 1000),
      groupBy: "day",
      timeZone: "UTC",
    });
    expect(costs.ok && costs.value.total.cost).toEqual({
      status: "priced",
      nanoUsd: 3_000_000_000,
    });
  });

  test("running: the actions of the dialogs reach the pool", async () => {
    const seeded = await seed("running");
    const change = { kind: "change", id: idIn(seeded, "per-ip-cap") } as const;
    const actions = app.resolve(TimelineActionsToken);
    expect((await actions.stop(idIn(seeded, "scout"))).ok).toBe(true);
    expect((await bodyOf("session", idIn(seeded, "scout"))).state).toBe("closed");
    expect((await actions.run(change, "interrupt")).ok).toBe(true);
    await until("the interrupt", async () => {
      const main = await bodyOf("session", idIn(seeded, "main"));
      const implementer = await bodyOf("session", idIn(seeded, "implementer"));
      return main.state === "idle" && main.held && implementer.state === "closed";
    });
    expect((await actions.run(change, "new-session")).ok).toBe(true);
    const { groups } = await bodyOf("change", change.id);
    expect(itemsOf(groups, "Sessions").filter((s) => s.startsWith("main"))).toEqual([
      "main: pending",
      "main: closed",
    ]);
  });

  test("loop", async () => {
    const seeded = await seed("loop");
    const ref = { kind: "change", id: idIn(seeded, "per-ip-cap") } as const;
    const phases = (await viewOf(ref)).rows.filter((r) => r.kind === "phase");
    expect(phases.map((r) => [r.title, r.outcome, r.note])).toEqual([
      ["Define", "done", undefined],
      ["Plan", "done", undefined],
      ["Build", "returned", undefined],
      ["Define (2)", "done", "U3 needs a requirement change"],
      ["Plan (2)", "current", undefined],
    ]);
    const documents = async (title: string) =>
      (await bodyOf("timeline-step", timelineStepId(ref, rowOf(phases, title).key))).documents;
    expect(await documents("Define")).toEqual([{ kind: "replaced" }]);
    expect((await documents("Define (2)"))[0]?.kind).toBe("references");
  });

  test("units", async () => {
    const seeded = await seed("units");
    const ref = { kind: "change", id: idIn(seeded, "per-ip-cap") } as const;
    const build = rowOf((await viewOf(ref)).rows, "Build");
    expect(
      build.units.map((u) => [u.name, u.status, u.waitsFor, u.steps.map((s) => s.name)]),
    ).toEqual([
      ["client-ip", "done", [], ["implement", "retry", "review", "fix", "re-review"]],
      ["api", "running", [], ["implement"]],
      ["form", "blocked", ["api"], []],
    ]);
    const steps = build.units[0]?.steps ?? [];
    expect(steps.map((s) => s.outcome)).toEqual(["red", "green", "findings", "green", "clean"]);
    expect(steps.every((s) => s.sessionId !== undefined)).toBe(true);
    const red = await bodyOf("timeline-step", timelineStepId(ref, steps[0]?.key ?? ""));
    expect(JSON.stringify(red.report)).toContain("expected 10.0.0.1");
    expect(itemsOf((await bodyOf("change", ref.id)).groups, "Sessions").toSorted()).toEqual([
      "implementer · api: running",
      "implementer · client-ip: closed",
      "main: idle",
      "reviewer · client-ip: closed",
    ]);
  });

  test("paused and idle", async () => {
    const paused = await seed("paused");
    const body = await bodyOf("change", idIn(paused, "per-ip-cap"));
    expect([body.status, body.actions]).toEqual(["paused", ["resume", "new-session"]]);
    await resetFixtureState(app, fixtureHandles());
    const idle = await seed("idle");
    expect((await bodyOf("change", idIn(idle, "per-ip-cap"))).actions).toEqual([
      "pause",
      "new-session",
    ]);
    expect(await bodyOf("session", idIn(idle, "main"))).toMatchObject({
      role: "main",
      state: "idle",
      held: false,
      agent: "fixture-agent",
      effort: "high",
    });
  });

  test("activity", async () => {
    const seeded = await seed("activity");
    const id = idIn(seeded, "main");
    const page = await timelines().activity(id);
    if (!page.ok) throw new Error(page.error.message);
    expect(page.value.rows.map((r) => r.seq)).toEqual(Array.from({ length: 50 }, (_, i) => i + 71));
    const [edit, command] = page.value.rows.slice(-2);
    expect(edit?.summary?.files).toEqual([{ path: "src/net/client-ip.ts", added: 1, removed: 1 }]);
    expect(command?.summary?.outputBytes).toBeGreaterThan(0);
    const detail = await timelines().activityDetail(id, 119);
    expect(detail.ok && detail.value.files[0]?.path).toBe("src/net/client-ip.ts");
  });

  test("shaping", async () => {
    const seeded = await seed("shaping");
    const id = idIn(seeded, "Rate limits");
    const body = await bodyOf("shaping", id);
    expect(body.findings).toEqual([
      {
        seq: 1,
        claim: "The limit is checked per request",
        status: "confirmed",
        evidence: ["src/limits/check.ts:12"],
      },
    ]);
    expect(itemsOf(body.groups, "Sources")[0]).toBe("#12 Issue 12");
    expect(itemsOf(body.groups, "Sessions")).toEqual(["shaping: running"]);
    const thread = await timelines().thread(id);
    expect(thread.ok && thread.value.messages.map((m) => m.author)).toEqual([
      "you",
      "orchestrator",
    ]);
  });

  test("shaping-spec-source", async () => {
    const seeded = await seed("shaping-spec-source");
    const { groups } = await bodyOf("shaping", idIn(seeded, "Rate limits"));
    expect(groups.find((g) => g.label === "Sources")?.items).toEqual([
      {
        kind: "reference",
        ref: `ref:requirement/${idIn(seeded, "Cap per IP")}@1`,
        label: "Cap per IP",
        itemKind: "requirement",
      },
      {
        kind: "reference",
        ref: formatReference({
          kind: "scenario",
          id: idIn(seeded, "The limit holds"),
          version: 1,
        }),
        label: "The limit holds",
        itemKind: "scenario",
      },
      { kind: "reference", label: "Scenario" },
    ]);
  });

  test("shaping-rounds", async () => {
    const seeded = await seed("shaping-rounds");
    const { rows } = await viewOf({ kind: "shaping", id: idIn(seeded, "Rate limits") });
    expect(rows.slice(-3).map((r) => [r.title, r.note])).toEqual([
      ["Brief submitted", undefined],
      ["Changes requested", "split the cap"],
      ["Brief submitted (2)", undefined],
    ]);
    const reviews = rows.slice(-3).map((r) => r.children.map((c) => [c.title, c.note, c.waiting]));
    expect(reviews).toEqual([
      [["Shaping review", "Changes requested", false]],
      [],
      [["Shaping review", 'Approve the brief of Shaping "Rate limits"?', true]],
    ]);
    const inputs = await timelines().inputs(idIn(seeded, "session"));
    if (!inputs.ok) throw new Error(inputs.error.message);
    expect(inputs.value.at(-1)).toMatchObject({
      text: "Changes requested: split the cap",
      state: "read",
    });
  });

  test("the review of a Shaping moves its live version, also when a decline withdraws it", async () => {
    const seeded = await seed("shaping-rounds");
    const id = idOf("shaping", idIn(seeded, "Rate limits"));
    const ref = { kind: "shaping", id } as const;
    const before = await timelines().version(ref);
    const declined = await ports().shapings.decline(id, "not needed", "user");
    expect(declined.ok).toBe(true);
    expect(await timelines().version(ref)).not.toBe(before);
    const { rows } = await viewOf(ref);
    expect(rows.at(-1)).toMatchObject({ title: "Declined", note: "not needed" });
    expect(rowOf(rows, "Brief submitted (2)")).toMatchObject({
      waiting: false,
      children: [{ title: "Shaping review", note: "Withdrawn" }],
    });
  });

  test("shaping-approved", async () => {
    const seeded = await seed("shaping-approved");
    const body = await bodyOf("shaping", idIn(seeded, "Login review"));
    expect(body.outcome?.kind === "approved" && body.outcome.changes.map((c) => c.label)).toEqual([
      "login-hardening",
    ]);
    expect(itemsOf(body.groups, "Sessions")).toEqual(["shaping: closed"]);
  });

  test("shaping-failed: a new session is offered and opens", async () => {
    const seeded = await seed("shaping-failed");
    const ref = { kind: "shaping", id: idIn(seeded, "Rate limits") } as const;
    const body = await bodyOf("shaping", ref.id);
    expect(itemsOf(body.groups, "Sessions")).toEqual(Array(3).fill("shaping: failed"));
    expect(body.actions).toEqual(["new-session"]);
    expect((await app.resolve(TimelineActionsToken).run(ref, "new-session")).ok).toBe(true);
    const after = await bodyOf("shaping", ref.id);
    expect(itemsOf(after.groups, "Sessions")[0]).toBe("shaping: pending");
    expect(after.actions).toEqual([]);
  });

  test("large", async () => {
    const seeded = await seed("large");
    const id = idIn(seeded, "per-ip-cap");
    const { rows } = await viewOf({ kind: "change", id });
    const { groups } = await bodyOf("change", id);
    expect({
      steps: rows.length,
      units: itemsOf(groups, "Units").length,
      reviews: itemsOf(groups, "Review").length,
      sessions: itemsOf(groups, "Sessions").length,
    }).toEqual({ steps: 60, units: 20, reviews: 40, sessions: 10 });
  });
});

describe("drive and count", () => {
  test("driveSession runs turns and records what the agent sent", async () => {
    const seeded = await seed("idle");
    const sessionId = idOf("session", idIn(seeded, "main"));
    await driveSessionOn(ports(), sessionId, [
      { kind: "start-turn" },
      { kind: "message", text: "<img src=x onerror=alert(1)>" },
      { kind: "tool-call", name: "bash", status: "completed", output: "ok" },
    ]);
    expect((await bodyOf("session", sessionId)).state).toBe("running");
    const page = await timelines().activity(sessionId);
    expect(page.ok && page.value.rows.map((r) => r.text)).toEqual([
      "<img src=x onerror=alert(1)>",
      "bash completed",
    ]);
    await driveSessionOn(ports(), sessionId, [{ kind: "finish-turn" }]);
    expect((await bodyOf("session", sessionId)).state).toBe("idle");
  });

  test("driveChange enters the next phase and merges, driveShaping records progress", async () => {
    const seeded = await seed("running");
    const changeId = idOf("change", idIn(seeded, "per-ip-cap"));
    await driveChangeOn(ports(), changeId, "next-phase");
    expect(rowOf((await viewOf({ kind: "change", id: changeId })).rows, "Review").outcome).toBe(
      "current",
    );
    await driveChangeOn(ports(), changeId, "merge");
    const { rows } = await viewOf({ kind: "change", id: changeId });
    expect(rows.at(-1)?.title).toBe("Merged");
    await resetFixtureState(app, fixtureHandles());
    const shaping = idOf("shaping", idIn(await seed("shaping"), "Rate limits"));
    await driveShapingOn(ports(), shaping, "surveyed the rate limiter");
    expect((await viewOf({ kind: "shaping", id: shaping })).rows.at(-1)?.note).toBe(
      "surveyed the rate limiter",
    );
  });

  test("the counter tells version reads from the others and starts again at a reset", async () => {
    const seeded = await seed("idle");
    const ref = { kind: "change", id: idIn(seeded, "per-ip-cap") } as const;
    const counter = fixtureHandles().timeline;
    counter.reset();
    await timelines().item(ref);
    await timelines().timeline(ref);
    await timelines().version(ref);
    expect(counter.calls()).toEqual({ reads: 2, versions: 1 });
    await resetFixtureState(app, fixtureHandles());
    expect(counter.calls()).toEqual({ reads: 0, versions: 0 });
  });
});

describe("resetFixture", () => {
  test("a resting session and what the fix loop stored are gone", async () => {
    const seeded = await seed("units");
    const changeId = idOf("change", idIn(seeded, "per-ip-cap"));
    const resting = idOf("session", idIn(seeded, "main"));
    await ports().sessions.setState(resting, "resting");
    const loop = sqliteFixLoopRepository(app.resolve(StoreToken));
    await loop.putBuild(buildOf({ changeId }));
    await loop.putAttempt(attemptOf({ changeId }));
    await loop.putReview(reviewOf({ changeId }));
    await resetFixtureState(app, fixtureHandles());
    expect(await timelines().item({ kind: "session", id: resting })).toBeNull();
    const db = app.resolve(StoreToken);
    for (const table of [
      "sessions",
      "fixloop_build",
      "fixloop_attempt",
      "fixloop_review",
    ] as const) {
      expect({ table, rows: await db.selectFrom(table).selectAll().execute() }).toEqual({
        table,
        rows: [],
      });
    }
    const effects = await db
      .selectFrom("store_effects")
      .select("kind")
      .where("kind", "like", "fixloop.%")
      .execute();
    expect(effects).toEqual([]);
  });

  test("no session and no row of a seed is left, and a board seed behaves as before", async () => {
    for (const scenario of ["running", "units", "shaping"] as const) {
      const seeded = await seed(scenario);
      await resetFixtureState(app, fixtureHandles());
      for (const id of Object.values(seeded.ids)) {
        expect(await timelines().item({ kind: "session", id })).toBeNull();
      }
    }
    const db = app.resolve(StoreToken);
    for (const table of [
      "sessions",
      "session_activity",
      "session_effort_triggers",
      "session_turns",
      "inputs",
      "input_transitions",
      "unit_plan",
      "unit",
      "unit_receipt",
      "review_round",
      "review_finding",
      "review_version",
      "request",
      "request_round",
      "scout_survey",
      "pool_agents",
    ] as const) {
      expect({ table, rows: await db.selectFrom(table).selectAll().execute() }).toEqual({
        table,
        rows: [],
      });
    }
    const board = await seedBoardScenario(boardSeedPorts(app, fixtureHandles()), {
      scenario: "flow-order",
    });
    const read = await app.resolve(BoardToken).read(board.projectId);
    expect(read.changes.map((g) => g.label)).toEqual(["Not started", "Define", "Build", "Closed"]);
    expect(await db.selectFrom("sessions").selectAll().execute()).toEqual([]);
  });
});
