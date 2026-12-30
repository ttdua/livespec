import type { ChangeId, DocId, SessionId, ShapingId } from "@livespec/contracts";
import { scenarioReferenceId } from "@livespec/durable-docs/server";
import type { SeededBoard } from "./board-seed.ts";
import {
  FINDINGS,
  createChange,
  issueSource,
  mergeChange,
  openShaping,
  proposedChange,
  unwrap,
} from "./board-seed-steps.ts";
import { until } from "./bounded-wait.ts";
import { openQuestion } from "./chat-seed.ts";
import type { TimelineScenario } from "../schemas/timeline-seed.ts";
import { fixtureWorktree } from "./fixture-sessions.ts";
import { FIXTURE_AGENT_ID } from "./timeline-cleanup.ts";
import { emitUpdate, finishTurn } from "./timeline-drive.ts";
import type { TimelineSeedPorts } from "./timeline-seed-ports.ts";
import {
  SESSION_MODEL_ID,
  addSubagent,
  readInputs,
  startTurn,
  storeEnded,
  storeIdle,
} from "./timeline-seed-sessions.ts";
import {
  announceWork,
  answerRequest,
  mainSessionOf,
  openDefineGate,
  recordUsage,
  requestReviewChanges,
  storeFinish,
  storeFixedFinding,
  storePlan,
  storeRound,
  storeStart,
  unitNamed,
  walkTo,
  type TimelineContext,
} from "./timeline-seed-steps.ts";
import { requirement } from "./specs-seed.ts";

export type SeededTimeline = SeededBoard;

type Ids = Record<string, string>;
type Seed = (ctx: TimelineContext) => Promise<Ids>;

const CHANGE = "per-ip-cap";
const SHAPING = "Rate limits";
const CLIENT_IP = "src/net/client-ip.ts";

const IMPLEMENTER = {
  kind: "implementer",
  difficulty: "medium",
  tags: [],
  files: [CLIENT_IP],
  fixRound: 0,
} as const;

/** Opens a Shaping, of issue 12 unless `sources` are given, and waits for its automatic session. */
async function openRateLimits(
  ctx: TimelineContext,
  title = SHAPING,
  sources: readonly unknown[] = [issueSource(12)],
): Promise<ShapingId> {
  const id = await openShaping(ctx, title, sources);
  await ctx.ports.shapingSessions.ensure(id);
  return id;
}

async function shapingSessionOf({ ports }: TimelineContext, id: ShapingId): Promise<SessionId> {
  const session = (await ports.pool.listSessions({ shapingId: id })).at(-1);
  if (session === undefined) throw new Error(`seed: Shaping ${id} has no session`);
  return session.id;
}

/** Runs the Shaping's session in the pool, idle and with its context read; returns its id. */
async function runShapingSession(ctx: TimelineContext, id: ShapingId): Promise<SessionId> {
  const session = await shapingSessionOf(ctx, id);
  await storeIdle(ctx.ports, session);
  await ctx.ports.recover();
  await readInputs(ctx.ports, session);
  return session;
}

/** Runs the change's main session in the pool, idle and with its Inputs read; returns its id. */
async function runMainSession(ctx: TimelineContext, id: ChangeId): Promise<SessionId> {
  const main = await mainSessionOf(ctx, id);
  await storeIdle(ctx.ports, main);
  await ctx.ports.recover();
  await readInputs(ctx.ports, main);
  return main;
}

/** An approval closes the Shaping's session in the background. */
const untilClosed = ({ ports }: TimelineContext, id: SessionId): Promise<void> =>
  until(`session ${id} closed`, async () => (await ports.pool.session(id))?.state === "closed");

/** Approves the brief in review as the user; returns the one change it creates. */
async function approveBrief({ ports }: TimelineContext, id: ShapingId): Promise<ChangeId> {
  await ports.approveReview(id);
  const { state } = unwrap(await ports.shapings.get(id));
  const created = state.stage === "approved" ? state.outcome.created[0] : undefined;
  if (created === undefined) throw new Error("seed: the Shaping created no change");
  return created.id;
}

/** Shapes `per-ip-cap`, which depends on a merged change; returns both and the Shaping. */
async function shapeChange(ctx: TimelineContext) {
  const { ports } = ctx;
  const dependency = await createChange(ctx, "socket-address");
  await mergeChange(ctx, dependency);
  const shaping = await openRateLimits(ctx);
  const proposed = { ...proposedChange(CHANGE, [12]), dependsOn: [{ change: dependency }] };
  unwrap(await ports.shapings.submitBrief(shaping, { changes: [proposed] }, "agent"));
  const change = await approveBrief(ctx, shaping);
  await untilClosed(ctx, await shapingSessionOf(ctx, shaping));
  return { dependency, shaping, change };
}

/** Walks the change to `build` with an answered question and an approved Define gate behind it. */
async function defineChange(ctx: TimelineContext, change: ChangeId): Promise<Ids> {
  const { ports, projectId } = ctx;
  await walkTo(ctx, change, "define");
  const answered = await openQuestion(
    { requests: ports.requests, steps: ports },
    projectId,
    change,
    {
      ask: "Count requests per IP?",
      whyNow: "The spec names the key",
      key: "timeline:answered",
    },
  );
  await answerRequest(ctx, answered.id, "a");
  const gate = await openDefineGate(ctx, change, answered.id);
  await answerRequest(ctx, gate, "approve");
  await walkTo(ctx, change, "plan", "build");
  return { answered: answered.id, gate };
}

/** Raises two questions in the change's current phase; the first one is withdrawn. */
async function askInBuild({ ports, projectId }: TimelineContext, change: ChangeId): Promise<Ids> {
  const requests = { requests: ports.requests, steps: ports };
  await ports.tick();
  const withdrawn = await openQuestion(requests, projectId, change, {
    ask: "Log refused requests?",
    whyNow: "The build adds the log line",
    key: "timeline:withdrawn",
  });
  unwrap(await ports.requests.withdraw(withdrawn.id, "The spec says so"));
  await ports.tick();
  const open = await openQuestion(requests, projectId, change, {
    ask: "Which address counts?",
    whyNow: "The cap needs it",
    key: "timeline:open",
  });
  return { withdrawn: withdrawn.id, open: open.id };
}

/** Runs a scout and an implementer of unit `client-ip` beside the main session, all in a turn. */
async function runTeam(ctx: TimelineContext, change: ChangeId): Promise<Ids> {
  const { ports, projectId } = ctx;
  const main = await mainSessionOf(ctx, change);
  const scout = await addSubagent(ports, projectId, change, { kind: "scout" });
  const implementer = await addSubagent(ports, projectId, change, IMPLEMENTER);
  const survey = await ports.scouts.open({
    id: scout,
    taskId: `fixture:${scout}`,
    projectId,
    subject: { kind: "change", changeId: change },
    dispatcher: main,
    task: "Survey the rate limiter",
  });
  unwrap(survey);
  const units = await storePlan(ctx, change, [{ name: "client-ip", files: [CLIENT_IP] }]);
  await storeStart(ctx, unitNamed(units, "client-ip"), { seq: 1, sessionId: implementer });
  await announceWork(ctx, change);
  await storeIdle(ports, scout);
  await storeIdle(ports, implementer);
  await runMainSession(ctx, change);
  await startTurn(ports, scout, "Survey the rate limiter");
  await startTurn(ports, implementer, "Implement client-ip");
  return { main, scout, implementer };
}

/** Leaves the main session in a turn with an acknowledged, read and a queued Input. */
async function giveInputs({ ports, projectId }: TimelineContext, main: SessionId): Promise<void> {
  unwrap(await ports.inputs.acknowledgeNext(main, "Capping per IP"));
  await startTurn(ports, main, "Build the cap");
  await ports.tick();
  const answer = await ports.pool.enqueue(
    main,
    {
      projectId,
      class: "answer",
      text: "Chose: Approve",
      idempotencyKey: `fixture:answer:${main}`,
    },
    { kind: "gate", id: `fixture:gate:${main}` },
  );
  unwrap(answer);
}

async function seedRunning(ctx: TimelineContext): Promise<Ids> {
  const { projectId } = ctx;
  const { dependency, shaping, change } = await shapeChange(ctx);
  const dependent = await createChange(ctx, "audit-log", [change]);
  const defined = await defineChange(ctx, change);
  const asked = await askInBuild(ctx, change);
  const team = await runTeam(ctx, change);
  await giveInputs(ctx, await mainSessionOf(ctx, change));
  await recordUsage(ctx, projectId, change, SESSION_MODEL_ID);
  return {
    [CHANGE]: change,
    "socket-address": dependency,
    "audit-log": dependent,
    [SHAPING]: shaping,
    ...defined,
    ...asked,
    ...team,
  };
}

/**
 * Writes the capability and the requirement `name` the change adds, its one scenario named
 * `<subject> holds`; returns the requirement's id.
 */
async function writeSpec(
  { ports, projectId }: TimelineContext,
  changeId: ChangeId,
  name: string,
  subject = name,
): Promise<DocId> {
  const add = async (kind: string, content: Record<string, unknown>) =>
    unwrap(await ports.docs.writeDelta({ projectId, changeId, op: "add", kind, content }));
  const { itemId } = await add("capability", {
    name: "rate-limit",
    purpose: "Caps requests.",
    paths: ["src/limits/**"],
  });
  const content = requirement(itemId, subject, "Each IP SHALL be capped.");
  const added = await add("requirement", { ...content, name });
  return added.itemId;
}

async function seedLoop(ctx: TimelineContext): Promise<Ids> {
  const { ports } = ctx;
  const change = await createChange(ctx, CHANGE);
  await walkTo(ctx, change, "define", "plan", "build");
  await ports.tick();
  const back = { phaseId: "define", reason: "U3 needs a requirement change" };
  unwrap(await ports.changes.returnToPhase(change, back, "agent"));
  await writeSpec(ctx, change, "Cap");
  await walkTo(ctx, change, "plan");
  return { [CHANGE]: change, main: await runMainSession(ctx, change) };
}

async function seedUnits(ctx: TimelineContext): Promise<Ids> {
  const { ports, projectId } = ctx;
  const change = await createChange(ctx, CHANGE);
  await walkTo(ctx, change, "build");
  const planned = await storePlan(ctx, change, [
    { name: "client-ip", files: [CLIENT_IP] },
    { name: "api", files: ["src/api/limits.ts"] },
    { name: "form", files: ["src/ui/limit-form.ts"], depends: ["api"] },
  ]);
  const implementer = await addSubagent(ports, projectId, change, IMPLEMENTER);
  const reviewer = await addSubagent(ports, projectId, change, { kind: "reviewer" });
  const api = await addSubagent(ports, projectId, change, IMPLEMENTER);
  const clientIp = unitNamed(planned, "client-ip");
  const work = (seq: number) => ({ seq, sessionId: implementer });
  const review = (number: number) => ({
    unitId: clientIp.id,
    number,
    reviewerSession: reviewer,
  });
  await storeStart(ctx, clientIp, work(1));
  await storeFinish(ctx, clientIp, work(1), "red");
  await storeStart(ctx, clientIp, work(3));
  await storeFinish(ctx, clientIp, work(3), "green");
  const round = await storeRound(ctx, change, review(1));
  await storeStart(ctx, clientIp, work(5));
  await storeFinish(ctx, clientIp, work(5), "green");
  await storeFixedFinding(ctx, change, round);
  await storeRound(ctx, change, review(2));
  await storeStart(ctx, unitNamed(planned, "api"), { seq: 1, sessionId: api });
  await announceWork(ctx, change);
  await storeEnded(ports, implementer, "closed");
  await storeEnded(ports, reviewer, "closed");
  await storeIdle(ports, api);
  const main = await runMainSession(ctx, change);
  await startTurn(ports, api, "Implement api");
  return {
    [CHANGE]: change,
    main,
    implementer,
    reviewer,
    "api-implementer": api,
    ...Object.fromEntries([...planned].map(([name, unit]) => [name, unit.id])),
  };
}

/** The change in `define` whose main session is idle. */
async function idleChange(ctx: TimelineContext) {
  const change = await createChange(ctx, CHANGE);
  await walkTo(ctx, change, "define");
  return { change, main: await runMainSession(ctx, change) };
}

async function seedIdle(ctx: TimelineContext): Promise<Ids> {
  const { change, main } = await idleChange(ctx);
  return { [CHANGE]: change, main };
}

/** The idle change in `define`, whose agent reported twice. */
async function seedProgress(ctx: TimelineContext): Promise<Ids> {
  const { ports } = ctx;
  const { change, main } = await idleChange(ctx);
  const reports = [
    { text: "spec drafted", mark: "progress" },
    { text: "waiting for the approval", mark: "ready" },
  ] as const;
  for (const report of reports) {
    await ports.tick();
    unwrap(await ports.changes.recordProgress(change, report, "agent"));
  }
  return { [CHANGE]: change, main };
}

async function seedPaused(ctx: TimelineContext): Promise<Ids> {
  const { ports } = ctx;
  const change = await createChange(ctx, CHANGE);
  await walkTo(ctx, change, "build");
  const main = await runMainSession(ctx, change);
  await ports.tick();
  unwrap(await ports.changes.pause(change, "user"));
  return { [CHANGE]: change, main };
}

/** Pairs of a message and a read before the last two rows of the 120. */
const ACTIVITY_PAIRS = 59;

async function seedActivity(ctx: TimelineContext): Promise<Ids> {
  const { ports } = ctx;
  const change = await createChange(ctx, CHANGE);
  await walkTo(ctx, change, "build");
  const main = await runMainSession(ctx, change);
  await startTurn(ports, main, "Build the cap");
  for (let n = 1; n <= ACTIVITY_PAIRS; n++) {
    await emitUpdate(ports, main, { kind: "message", text: `Step ${n}` });
    await emitUpdate(ports, main, { kind: "tool-call", name: "read", status: "completed" });
  }
  await emitUpdate(ports, main, {
    kind: "tool-call",
    name: "edit",
    status: "completed",
    diffs: [
      {
        path: `${fixtureWorktree(change)}/${CLIENT_IP}`,
        oldText: 'export const clientIp = (r) => r.headers.get("x-forwarded-for");\n',
        newText: "export const clientIp = (r) => r.socket.remoteAddress;\n",
      },
    ],
  });
  await emitUpdate(ports, main, {
    kind: "tool-call",
    name: "bash",
    status: "completed",
    output: "bun test src/net/client-ip.ts\n 4 pass\n 0 fail\n",
  });
  await finishTurn(ports, main);
  return { [CHANGE]: change, main };
}

async function seedShaping(ctx: TimelineContext): Promise<Ids> {
  const { ports, projectId } = ctx;
  const id = await openRateLimits(ctx);
  await ports.tick();
  unwrap(await ports.shapings.recordFindings(id, FINDINGS, "agent"));
  const thread = { kind: "shaping", id } as const;
  const { orchestrator } = ports;
  const key = (name: string) => `timeline:${projectId}:${name}`;
  await ports.tick();
  unwrap(
    await orchestrator.postUserMessage({
      projectId,
      thread,
      key: key("ask"),
      text: "Cap each IP on its own",
    }),
  );
  await ports.tick();
  unwrap(
    await orchestrator.postOrchestratorMessage({
      projectId,
      thread,
      key: key("reply"),
      text: "The survey covers it",
    }),
  );
  await ports.tick();
  unwrap(
    await orchestrator.postOrchestratorMessage({
      projectId,
      key: key("other"),
      text: "Another topic of the project",
    }),
  );
  const session = await runShapingSession(ctx, id);
  await startTurn(ports, session, "Shape the rate limits");
  return { [SHAPING]: id, session };
}

const LIVING_REQUIREMENT = "Cap per IP";
const SCENARIO_SUBJECT = "The limit";
const LIVING_SCENARIO = `${SCENARIO_SUBJECT} holds`;
const GONE_SCENARIO = `${SCENARIO_SUBJECT} resets`;

/**
 * A Shaping whose sources are a living requirement, that requirement's scenario and a scenario it
 * does not have.
 */
async function seedShapingSpecSource(ctx: TimelineContext): Promise<Ids> {
  const { ports, projectId } = ctx;
  const change = await createChange(ctx, CHANGE);
  const requirementId = await writeSpec(ctx, change, LIVING_REQUIREMENT, SCENARIO_SUBJECT);
  unwrap(await ports.docs.applyOnMerge(projectId, change));
  const scenarioId = scenarioReferenceId(requirementId, LIVING_SCENARIO);
  const goneId = scenarioReferenceId(requirementId, GONE_SCENARIO);
  const sources = [
    `requirement/${requirementId}`,
    `scenario/${scenarioId}`,
    `scenario/${goneId}`,
  ].map((ref) => ({ kind: "reference", ref, version: "1" }));
  const id = await openRateLimits(ctx, SHAPING, sources);
  const session = await runShapingSession(ctx, id);
  return {
    [SHAPING]: id,
    [LIVING_REQUIREMENT]: requirementId,
    [LIVING_SCENARIO]: scenarioId,
    session,
  };
}

async function seedShapingRounds(ctx: TimelineContext): Promise<Ids> {
  const { shapings } = ctx.ports;
  const id = await openRateLimits(ctx);
  const session = await runShapingSession(ctx, id);
  await ctx.ports.tick();
  unwrap(await shapings.submitBrief(id, { changes: [proposedChange(CHANGE, [12])] }, "agent"));
  await ctx.ports.tick();
  await requestReviewChanges(ctx, id, "split the cap");
  await readInputs(ctx.ports, session);
  await ctx.ports.tick();
  const split = [proposedChange(CHANGE, [12]), proposedChange("burst-cap", [])];
  unwrap(await shapings.submitBrief(id, { changes: split }, "agent"));
  return { [SHAPING]: id, session };
}

async function seedShapingApproved(ctx: TimelineContext): Promise<Ids> {
  const { shapings, tick } = ctx.ports;
  const id = await openRateLimits(ctx, "Login review");
  const session = await runShapingSession(ctx, id);
  await tick();
  const brief = { changes: [proposedChange("login-hardening", [12])] };
  unwrap(await shapings.submitBrief(id, brief, "agent"));
  await tick();
  const change = await approveBrief(ctx, id);
  await untilClosed(ctx, session);
  return { "Login review": id, "login-hardening": change, session };
}

const FAILED_SESSIONS = 3;

async function seedShapingFailed(ctx: TimelineContext): Promise<Ids> {
  const { ports } = ctx;
  const id = await openRateLimits(ctx);
  const first = await ports.sessions.find(await shapingSessionOf(ctx, id));
  if (first === undefined) throw new Error("seed: the Shaping session vanished");
  await storeEnded(ports, first.id, "failed");
  for (let generation = 2; generation <= FAILED_SESSIONS; generation++) {
    await ports.tick();
    const next = { ...first, id: ports.ids.next("session"), generation };
    await ports.sessions.insert({ ...next, createdAt: ports.clock.now() });
    await storeEnded(ports, next.id, "failed");
  }
  return { [SHAPING]: id };
}

const LARGE = { steps: 60, units: 20, roundsPerUnit: 2, subagents: 9 } as const;

async function seedLarge(ctx: TimelineContext): Promise<Ids> {
  const { ports, projectId } = ctx;
  const change = await createChange(ctx, CHANGE);
  await walkTo(ctx, change, "build");
  const sessions: SessionId[] = [];
  for (let n = 0; n < LARGE.subagents; n++) {
    const session = await addSubagent(ports, projectId, change, IMPLEMENTER);
    await storeEnded(ports, session, "closed");
    sessions.push(session);
  }
  const names = Array.from({ length: LARGE.units }, (_, n) => `unit-${n + 1}`);
  const planned = await storePlan(
    ctx,
    change,
    names.map((name) => ({ name, files: [`src/${name}.ts`] })),
  );
  for (const [n, unit] of [...planned.values()].entries()) {
    const sessionId = sessions[n % sessions.length];
    if (sessionId === undefined) throw new Error("seed: no session for the unit");
    await storeStart(ctx, unit, { seq: 1, sessionId });
    await storeFinish(ctx, unit, { seq: 1, sessionId }, "green");
    for (let number = 1; number <= LARGE.roundsPerUnit; number++) {
      await storeRound(ctx, change, { unitId: unit.id, number, reviewerSession: sessionId });
    }
  }
  await announceWork(ctx, change);
  const main = await runMainSession(ctx, change);
  for (let step = (await ports.changes.timeline(change)).length; step < LARGE.steps; step += 2) {
    await ports.tick();
    unwrap(await ports.changes.pause(change, "user"));
    await ports.tick();
    unwrap(await ports.changes.resume(change, "user"));
  }
  return { [CHANGE]: change, main };
}

const SEEDS: Record<TimelineScenario, Seed> = {
  running: seedRunning,
  loop: seedLoop,
  units: seedUnits,
  paused: seedPaused,
  idle: seedIdle,
  progress: seedProgress,
  activity: seedActivity,
  shaping: seedShaping,
  "shaping-spec-source": seedShapingSpecSource,
  "shaping-rounds": seedShapingRounds,
  "shaping-approved": seedShapingApproved,
  "shaping-failed": seedShapingFailed,
  large: seedLarge,
};

/** Recovering the pool would fail these: their agents are not the scripted one. */
async function refuseForeignSessions({
  sessions,
}: Pick<TimelineSeedPorts, "sessions">): Promise<void> {
  const live = await sessions.listLive();
  const foreign = live.filter((session) => session.agentId !== FIXTURE_AGENT_ID);
  if (foreign.length === 0) return;
  throw new Error(
    `seedTimeline: the database holds ${foreign.length} open sessions the fixture did not create, which a seed would fail; use another LIVESPEC_DATA_DIR`,
  );
}

/**
 * Seeds one timeline scenario into the project `acme/timeline-<scenario>`, its sessions running in
 * the session pool on the scripted agent; returns the ids by name. Refused while a timeline is
 * seeded: recovering the pool again would resume sessions that are open. Also refused, before
 * anything is stored, while the database holds a live session of another agent.
 */
export async function seedTimelineScenario(
  ports: TimelineSeedPorts,
  scenario: TimelineScenario,
): Promise<SeededTimeline> {
  await refuseForeignSessions(ports);
  if (!(await ports.addAgent())) {
    throw new Error("seedTimeline: a timeline is already seeded, call resetFixture first");
  }
  const projectId = await ports.projects.ensure(`timeline-${scenario}`);
  ports.usePool(projectId);
  await ports.restorePricing();
  const ids = await SEEDS[scenario]({ ports, projectId, scenario: `timeline-${scenario}` });
  return { projectId, ids };
}
