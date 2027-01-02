import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok, type ChangeId, type SessionRole } from "@livespec/contracts";
import type { SessionBinding, SubjectStatus } from "@livespec/mcp";
import {
  readChangeStatus,
  type ChangeStatusSources,
} from "../../../../apps/web/src/lib/server/composition/change-agent/change-status.ts";
import {
  ChangesToken,
  DurableDocsToken,
  EffectDispatcherToken,
  ProjectsToken,
  RequestsToken,
  ScoutsToken,
  ShapingsToken,
  StoreToken,
  ToolCallsToken,
  ToolRegistryToken,
  UnitsToken,
  UserAnswersToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { openShaping, seedChange, STARTED } from "../../support/sessions.ts";
import { holderOf } from "../support/restarts.ts";
import { answerReview } from "../support/app-setup.ts";
import { requestedGate, writeDrafts } from "./gate-support.ts";
import { answerOf, planHarness, runsEnded, unitArg } from "./plan-support.ts";
import { agentHarness, bindingOf, userAnswers, type AgentWorld } from "./support.ts";

const harness = agentHarness();
const plans = planHarness();
afterEach(async () => {
  await harness.cleanUp();
  await plans.cleanUp();
});

const MAIN_TOOLS = [
  "acknowledge_message",
  "ask_question",
  "edit_spec_delta",
  "hand_back_message",
  "next_phase",
  "reply_to_request",
  "report_progress",
  "request_gate",
  "return_to_phase",
  "write_change_document",
];
const TALK_TOOLS = [
  "acknowledge_message",
  "ask_question",
  "hand_back_message",
  "next_phase",
  "reply_to_request",
  "report_progress",
  "return_to_phase",
];
const PLAN_TOOLS = [...TALK_TOOLS, "request_gate", "write_plan"].toSorted();
const OF_KIND = { specify: MAIN_TOOLS, plan: PLAN_TOOLS } as const;
const PAUSED_TOOLS = [
  "acknowledge_message",
  "hand_back_message",
  "reply_to_request",
  "report_progress",
];
const REVIEW_TOOLS = ["acknowledge_message", "reply_to_request", "report_progress"];
const SCOUT_TOOLS = ["record_scout_findings", "submit_scout_result"];

const QUESTION = {
  question: "Per address or per user?",
  whyNow: "It shapes the limit",
  candidates: [
    { label: "Address", consequence: "Simple" },
    { label: "User", consequence: "Needs auth" },
  ],
  evidence: ["ref:change/c1@1"],
  ifLater: "I assume per address",
};

/** Valid arguments of every tool with a state check. */
const ARGS: Readonly<Record<string, unknown>> = {
  write_change_document: { problem: "Bursts" },
  edit_spec_delta: {
    operations: [{ op: "add", kind: "glossary-term", content: { term: "Cap", definition: "A." } }],
  },
  request_gate: { ask: "Approve the spec?", whyNow: "Done", ifLater: "It waits" },
  ask_question: QUESTION,
  reply_to_request: { request: "missing", text: "Per address." },
  acknowledge_message: { line: "Noted" },
  report_progress: { text: "Working", mark: "progress" },
  hand_back_message: { message: "missing", reason: "out of scope" },
  write_plan: {
    units: [
      {
        name: "form",
        covers: [],
        scenarios: [],
        files: ["src/form.ts"],
        depends: [],
        verify: "bun test",
        difficulty: "low",
      },
    ],
  },
  next_phase: {},
  return_to_phase: { phase: "define", reason: "again" },
  record_findings: {
    findings: [
      { claim: "c", status: "confirmed", evidence: [{ kind: "link", url: "https://a.test" }] },
    ],
  },
  submit_shaping_brief: { decisions: ["d"], changes: [], amendments: [], noChangeReason: "none" },
  dispatch_subagent: { task: "Look" },
  record_scout_findings: {
    findings: [
      { text: "t", files: [{ path: "a.ts" }], evidence: [{ kind: "link", url: "https://a.test" }] },
    ],
  },
  submit_scout_result: { summary: "s", openPoints: [] },
};

/** The Shaping tool takes no progress mark. */
const argsOf = (role: SessionRole, tool: string): unknown =>
  role === "shaping" && tool === "report_progress" ? { text: "Working" } : ARGS[tool];

async function statusOf(w: AgentWorld, binding: SessionBinding): Promise<SubjectStatus> {
  const result = await w.app.resolve(ToolCallsToken).call(binding, "get_status", {});
  if (result.outcome !== "ok") throw new Error(JSON.stringify(result));
  return JSON.parse(JSON.stringify(result.data)) as SubjectStatus;
}

const mainStatus = (w: AgentWorld, changeId: ChangeId = w.changeId, sessionId = w.s1) =>
  statusOf(w, bindingOf(w.projectId, changeId, sessionId));

/**
 * Calls every tool of the binding's role that has a state check and compares each with the status
 * read just before it; answers the actions listed before the first call.
 */
async function listedMatchesChecks(w: AgentWorld, binding: SessionBinding) {
  const registry = w.app.resolve(ToolRegistryToken);
  const checked = registry
    .list(binding.role)
    .map((tool) => tool.name)
    .filter((name) => registry.get(binding.role, name)?.check !== undefined);
  const { allowedActions } = await statusOf(w, binding);
  expect(allowedActions.filter((tool) => !checked.includes(tool))).toEqual([]);
  for (const tool of checked) {
    const listed = (await statusOf(w, binding)).allowedActions.includes(tool);
    const result = await w.app
      .resolve(ToolCallsToken)
      .call(binding, tool, argsOf(binding.role, tool));
    expect(result.outcome).not.toBe("invalid");
    expect([tool, result.outcome !== "refused"]).toEqual([tool, listed]);
  }
  return allowedActions;
}

const shapingBinding = (w: AgentWorld, id: string, role: SessionRole): SessionBinding => ({
  sessionId: idOf("session", "shaping-session"),
  projectId: w.projectId,
  subject: { kind: "shaping", id: idOf("shaping", id) },
  role,
  taskId: `shaping:${id}`,
});

const brief = {
  decisions: ["cap it"],
  changes: [{ base: "per-ip-cap", intent: "Cap", scope: "api", outOfScope: "ui", covers: [12] }],
};

async function submitted(w: AgentWorld, shapingId: ReturnType<typeof idOf<"shaping">>) {
  const done = await w.app.resolve(ShapingsToken).submitBrief(shapingId, brief, "agent");
  if (!done.ok) throw new Error(done.error.code);
}

async function survey(w: AgentWorld, id: string, subject: "shaping" | "change", of: string) {
  const opened = await w.app.resolve(ScoutsToken).open({
    id: idOf("session", id),
    taskId: `scout:${id}`,
    projectId: w.projectId,
    subject:
      subject === "shaping"
        ? { kind: "shaping", shapingId: idOf("shaping", of) }
        : { kind: "change", changeId: idOf("change", of) },
    dispatcher: w.s1,
    task: `Look into ${id}`,
  });
  if (!opened.ok) throw new Error(opened.error.code);
}

async function submitSurvey(w: AgentWorld, id: string) {
  const done = await w.app
    .resolve(ScoutsToken)
    .submit(`scout:${id}`, { summary: "s", openPoints: [] });
  if (!done.ok) throw new Error(done.error.code);
}

async function pinOf(w: AgentWorld) {
  const found = await w.app.resolve(ChangesToken).get(w.changeId);
  if (!found.ok || found.value.state.stage !== "started") throw new Error("not started");
  return found.value.state.pin;
}

describe("Status of a change", () => {
  test("Status at the start of define", async () => {
    const w = await harness.started();
    expect(await mainStatus(w)).toEqual({
      subject: { kind: "change", id: w.changeId, title: "per-ip-cap" },
      phase: "define",
      status: "running",
      openRequests: [],
      units: [],
      allowedActions: MAIN_TOOLS,
      change: {
        iteration: 1,
        paused: false,
        gate: { required: false, state: "none" },
        drafts: [],
      },
    });
  });

  test("Plan that needs the user", async () => {
    const w = await plans.planning();
    const projects = w.app.resolve(ProjectsToken);
    const project = await projects.get(w.projectId);
    if (!project.ok) throw new Error(project.error.code);
    const changed = await projects.changeSettings(w.projectId, project.value.settings.version, {
      planGate: "on-escalation",
    });
    expect(changed.ok).toBe(true);
    await answerOf(w, "write_plan", {
      units: [unitArg("store", w.requirementId, { tags: ["data"] })],
    });
    await runsEnded(w);

    const status = await mainStatus(w);

    expect(status.change?.gate).toEqual({
      required: true,
      state: "none",
      reasons: ["data: store changes data"],
    });
    expect(status.change?.drafts).toContain(`ref:document/unit-plan%3A${w.changeId}@1`);
  });

  test("a change whose Define gate waits for the user is waiting for you", async () => {
    const w = await harness.started();
    await writeDrafts(w);
    await requestedGate(w);
    expect((await mainStatus(w)).status).toBe("waiting-for-you");
  });

  test("Status after the approval", async () => {
    const w = await harness.started();
    await writeDrafts(w);
    const gate = await requestedGate(w);
    await userAnswers(w.app).approve(gate.requestId);
    const status = await mainStatus(w);
    expect(status.change).toEqual({
      iteration: 1,
      paused: false,
      gate: { required: true, state: "approved", requestId: gate.requestId },
      drafts: [
        `ref:document/change-document%3A${w.changeId}@1`,
        `ref:document/spec-delta%3A${w.changeId}@1`,
      ],
    });
    expect(status.openRequests).toEqual([]);
    expect(status.allowedActions).toEqual(TALK_TOOLS);
  });

  test("an unknown change is not found", async () => {
    const w = await harness.started();
    const binding = bindingOf(w.projectId, idOf("change", "nope"), w.s1);
    expect(await w.app.resolve(ToolCallsToken).call(binding, "get_status", {})).toMatchObject({
      outcome: "failed",
      code: "not-found",
    });
  });

  test("a change that is not started or closed has no phase and no gate", async () => {
    const w = await harness.started();
    const store = w.app.resolve(StoreToken);
    const unstarted = await seedChange(store, w.projectId, "later", { stage: "not-started" });
    expect(await mainStatus(w, unstarted)).toMatchObject({
      phase: "",
      allowedActions: [],
      change: { paused: false, drafts: [] },
    });
    expect((await mainStatus(w, unstarted)).change).not.toHaveProperty("gate");
    expect((await w.app.resolve(ChangesToken).abandon(w.changeId, "user")).ok).toBe(true);
    const closed = await mainStatus(w);
    expect(closed).toMatchObject({ phase: "", status: "abandoned", allowedActions: [] });
    expect(closed.change).toEqual({ paused: false, drafts: [] });
  });

  const sourcesOf = (w: AgentWorld): ChangeStatusSources => ({
    changes: w.app.resolve(ChangesToken),
    requests: w.app.resolve(RequestsToken),
    docs: w.app.resolve(DurableDocsToken),
    units: w.app.resolve(UnitsToken),
    scouts: w.app.resolve(ScoutsToken),
  });

  test("lists the units of the plan with their states, dropped ones left out", async () => {
    const w = await harness.started();
    const view = await w.app.resolve(UnitsToken).listUnits(w.changeId);
    const unit = (name: string, dropped: boolean) => ({
      id: idOf("unit", name),
      name,
      status: "ready" as const,
      dropped,
    });
    const units = [unit("kept", false), unit("gone", true)];
    const sources: ChangeStatusSources = {
      ...sourcesOf(w),
      units: {
        listUnits: async () => ({ ...view, units: units as unknown as typeof view.units }),
        planReview: async () => [],
      },
    };
    const read = await readChangeStatus(sources, bindingOf(w.projectId, w.changeId, w.s1));
    expect(read).toMatchObject(ok({ units: [{ id: "kept", title: "kept", status: "ready" }] }));
    expect(read.ok && read.value.units).toHaveLength(1);
  });

  test("does not list request_gate in a phase whose gate is self", async () => {
    const w = await harness.started();
    const changes = w.app.resolve(ChangesToken);
    const sources: ChangeStatusSources = {
      ...sourcesOf(w),
      changes: {
        row: (id) => changes.row(id),
        document: (id) => changes.document(id),
        phaseGate: async (id) => {
          const found = await changes.phaseGate(id);
          return found.ok ? ok({ ...found.value, gate: "self" as const }) : found;
        },
      },
    };
    const read = await readChangeStatus(sources, bindingOf(w.projectId, w.changeId, w.s1));
    expect(read.ok && read.value.allowedActions).toEqual(
      MAIN_TOOLS.filter((tool) => tool !== "request_gate"),
    );
  });

  test("answers as closed when the change closes while it is read, and fails on a broken pin", async () => {
    const w = await harness.started();
    const changes = w.app.resolve(ChangesToken);
    const binding = bindingOf(w.projectId, w.changeId, w.s1);
    const failing = (code: "change-closed" | "pack-not-installed"): ChangeStatusSources => ({
      ...sourcesOf(w),
      changes: {
        row: (id) => changes.row(id),
        document: (id) => changes.document(id),
        phaseGate: async () => err(domainError(code, "refused")),
      },
    });
    const closed = await readChangeStatus(failing("change-closed"), binding);
    expect(closed).toMatchObject(ok({ allowedActions: [], change: { paused: false, drafts: [] } }));
    expect(closed.ok && closed.value.change).not.toHaveProperty("gate");
    expect(await readChangeStatus(failing("pack-not-installed"), binding)).toMatchObject({
      ok: false,
      error: { code: "pack-not-installed" },
    });
  });
});

describe("Status of a Shaping", () => {
  test("Status during the review", async () => {
    const w = await harness.started();
    const shapingId = await openShaping(w.app, w.projectId);
    const shapings = w.app.resolve(ShapingsToken);
    const recorded = await shapings.recordFindings(
      shapingId,
      [
        {
          claim: "No limit today",
          status: "confirmed",
          evidence: [{ kind: "link", url: "https://a.test" }],
        },
      ],
      "agent",
    );
    expect(recorded.ok).toBe(true);
    await survey(w, "sc1", "shaping", shapingId);
    await submitSurvey(w, "sc1");
    const done = await w.app.resolve(ScoutsToken).byTask("scout:sc1");
    await submitted(w, shapingId);
    const status = await statusOf(w, shapingBinding(w, shapingId, "shaping"));
    const requests = await w.app
      .resolve(RequestsToken)
      .listByItem(w.projectId, { kind: "shaping", shapingId });
    expect(requests).toHaveLength(1);
    expect(status).toEqual({
      subject: { kind: "shaping", id: shapingId, title: "Cap" },
      phase: "",
      status: "waiting-for-you",
      openRequests: requests.map((r) => ({ id: r.id, kind: "shaping-review", title: r.ask })),
      units: [],
      allowedActions: REVIEW_TOOLS,
      shaping: {
        stage: "active",
        inReview: true,
        findings: [{ claim: "No limit today", status: "confirmed" }],
        surveys: [
          {
            reference: `ref:session/sc1@${done?.version}`,
            task: "Look into sc1",
            state: "submitted",
          },
        ],
      },
    });
  });

  test("an unknown Shaping is not found", async () => {
    const w = await harness.started();
    const binding = shapingBinding(w, "nope", "shaping");
    expect(await w.app.resolve(ToolCallsToken).call(binding, "get_status", {})).toMatchObject({
      outcome: "failed",
      code: "not-found",
    });
  });
});

describe("Allowed actions and requested changes in a status", () => {
  test("Listed exactly when allowed", async () => {
    const w = await harness.started();
    const main = (changeId: ChangeId) => bindingOf(w.projectId, changeId, w.s1);

    expect(await listedMatchesChecks(w, main(w.changeId))).toEqual(MAIN_TOOLS);
    await writeDrafts(w);
    await userAnswers(w.app).approve((await requestedGate(w)).requestId);
    expect(await listedMatchesChecks(w, main(w.changeId))).toEqual(TALK_TOOLS);

    const store = w.app.resolve(StoreToken);
    const pin = await pinOf(w);
    const kinds = { define: "specify", plan: "plan", build: "build", review: "review" } as const;
    for (const [phaseId, kind] of Object.entries({ ...kinds, ship: "ship" as const })) {
      const id = await seedChange(store, w.projectId, `in-${phaseId}`, {
        ...STARTED,
        pin,
        phase: { phaseId, kind, iteration: 1 },
      });
      const expected = kind === "specify" || kind === "plan" ? OF_KIND[kind] : TALK_TOOLS;
      expect(await listedMatchesChecks(w, main(id))).toEqual(expected);
    }
    const paused = await seedChange(store, w.projectId, "paused", {
      ...STARTED,
      pin,
      paused: true,
    });
    expect(await listedMatchesChecks(w, main(paused))).toEqual(PAUSED_TOOLS);
    const unstarted = await seedChange(store, w.projectId, "later", { stage: "not-started" });
    expect(await listedMatchesChecks(w, main(unstarted))).toEqual([]);
    expect((await w.app.resolve(ChangesToken).abandon(w.changeId, "user")).ok).toBe(true);
    expect(await listedMatchesChecks(w, main(w.changeId))).toEqual([]);

    const active = await openShaping(w.app, w.projectId, { number: 12 });
    const approved = await openShaping(w.app, w.projectId, { number: 12 });
    const queued = await openShaping(w.app, w.projectId, { number: 13 });
    const shaping = (id: string) => shapingBinding(w, id, "shaping");
    expect(await listedMatchesChecks(w, shaping(queued))).toEqual([]);
    await submitted(w, approved);
    expect(await listedMatchesChecks(w, shaping(approved))).toEqual(REVIEW_TOOLS);
    expect((await answerReview(w.app, approved, "approve")).ok).toBe(true);
    expect(await listedMatchesChecks(w, shaping(approved))).toEqual([]);
    expect(await listedMatchesChecks(w, shaping(active))).toContain("record_findings");
    const declined = await openShaping(w.app, w.projectId, { number: 14 });
    const decline = await w.app.resolve(ShapingsToken).decline(declined, "no", "user");
    expect(decline.ok).toBe(true);
    expect(await listedMatchesChecks(w, shaping(declined))).toEqual([]);

    const scout = (id: string, of: string, subject: "shaping" | "change"): SessionBinding => ({
      ...(subject === "shaping"
        ? shapingBinding(w, of, "scout")
        : { ...main(idOf("change", of)), role: "scout" }),
      taskId: `scout:${id}`,
    });
    for (const subject of ["shaping", "change"] as const) {
      const of = subject === "shaping" ? active : paused;
      expect(await listedMatchesChecks(w, scout(`no-${subject}`, of, subject))).toEqual([]);
      await survey(w, `open-${subject}`, subject, of);
      expect(await listedMatchesChecks(w, scout(`open-${subject}`, of, subject))).toEqual(
        SCOUT_TOOLS,
      );
      expect(await listedMatchesChecks(w, scout(`open-${subject}`, of, subject))).toEqual([]);
      await survey(w, `left-${subject}`, subject, of);
      await w.app.resolve(ScoutsToken).reconcile(`scout:left-${subject}`);
      expect(await listedMatchesChecks(w, scout(`left-${subject}`, of, subject))).toEqual([]);
    }

    for (const role of ["implementer", "reviewer", "verifier"] as const) {
      expect(await listedMatchesChecks(w, { ...main(paused), role })).toEqual([]);
    }
  });

  test("Comment of Request changes", async () => {
    const w = await harness.started();
    await writeDrafts(w);
    const gate = await requestedGate(w);
    const comment = { target: "requirement/d-1", label: "Per-IP cap", text: "Name the limit" };
    const { contentVersion } = await userAnswers(w.app).view(gate.requestId);
    const sent = await w.app
      .resolve(UserAnswersToken)
      .requestChanges(idOf("request", gate.requestId), {
        notes: "Split the scenario",
        comments: [comment],
        contentVersion,
      });
    expect(sent.ok).toBe(true);
    const status = await mainStatus(w, w.changeId, w.s1);
    expect(status.openRequests.map((r) => r.requestedChanges?.comments)).toEqual([[comment]]);
  });

  test("Notes of Request changes", async () => {
    const w = await harness.started();
    await writeDrafts(w);
    const gate = await requestedGate(w);
    const answers = userAnswers(w.app);
    const comment = { target: "claim:0", text: "Name the limit" };
    const { contentVersion } = await answers.view(gate.requestId);
    const sent = await w.app
      .resolve(UserAnswersToken)
      .requestChanges(idOf("request", gate.requestId), {
        notes: "Split the scenario",
        comments: [comment],
        contentVersion,
      });
    expect(sent.ok).toBe(true);
    await w.app.resolve(EffectDispatcherToken).runDue();
    const replaced = await w.app.resolve(ChangesToken).replaceMainSession(w.changeId, "user");
    expect(replaced.ok).toBe(true);
    const s2 = await holderOf(w.app, w.changeId);
    expect(s2).not.toBe(w.s1);
    const status = await mainStatus(w, w.changeId, s2);
    expect(status.openRequests).toEqual([
      {
        id: gate.requestId,
        kind: "define-gate",
        title: "Approve the spec?",
        awaitingRevision: true,
        requestedChanges: { notes: "Split the scenario", comments: [comment] },
      },
    ]);
    expect(status.change?.gate).toEqual({
      required: true,
      state: "awaiting-revision",
      requestId: gate.requestId,
    });
  });
});
