import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import { idOf } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import {
  REQUEST_SCENARIOS,
  type RequestScenario,
  type RequestStep,
} from "../../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";
import { plainText } from "../../../apps/web/src/lib/features/references/domain.ts";
import { resetFixtureState } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts";
import {
  devFixtureAdapters,
  fixtureHandles,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";
import {
  driveRequestOn,
  requestRoundsOn,
} from "../../../apps/web/src/lib/features/dev-fixture/server/request-drive.ts";
import { requestSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/request-seed-ports.ts";
import {
  seedRequestScenario,
  type SeededRequest,
} from "../../../apps/web/src/lib/features/dev-fixture/server/request-seed.ts";
import {
  resetAppScopeForTest,
  setDevComposer,
} from "../../../apps/web/src/lib/server/composition/app-scope.ts";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  ChangesToken,
  DialogDraftsToken,
  DurableDocsToken,
  ForgeItemsToken,
  RequestsToken,
  ShapingsToken,
  StoreToken,
  WaitingRequestsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

let dir = "";
let app: Scope;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-request-seed-"));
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
});
afterAll(async () => {
  resetAppScopeForTest();
  await app.dispose();
  await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
  await rm(dir, { recursive: true, force: true });
});
beforeEach(() => resetFixtureState(app, fixtureHandles()));

const ports = () => requestSeedPorts(app, fixtureHandles());
const seed = (scenario: RequestScenario) => seedRequestScenario(ports(), scenario);

function requestIdOf({ ids }: SeededRequest) {
  return idOf("request", ids["request"] ?? "");
}

async function viewOf(seeded: SeededRequest) {
  const found = await app.resolve(RequestsToken).get(requestIdOf(seeded));
  if (!found.ok) throw new Error(found.error.message);
  return found.value;
}

const drive = (seeded: SeededRequest, step: RequestStep) =>
  driveRequestOn(ports(), {
    projectId: seeded.projectId,
    requestId: requestIdOf(seeded),
    step,
  });

async function cardsOf(seeded: SeededRequest): Promise<number> {
  const rows = await app
    .resolve(StoreToken)
    .selectFrom("orchestrator_chat_refs")
    .selectAll()
    .where("project_id", "=", seeded.projectId)
    .execute();
  return rows.filter((row) => JSON.stringify(row).includes(requestIdOf(seeded))).length;
}

const waitingIds = async (seeded: SeededRequest) =>
  (await app.resolve(WaitingRequestsToken).list(seeded.projectId)).map((r) => r.id as string);

const statusesOf = (view: Awaited<ReturnType<typeof viewOf>>) =>
  view.evidence.map((e) => `${e.reference.kind}:${e.status}`);

async function citedCap({ projectId }: SeededRequest) {
  const living = await app.resolve(DurableDocsToken).living(projectId);
  return living.find((i) => i.kind === "requirement" && i.content.name === "Per-IP cap")?.id;
}

const GATE_EVIDENCE = ["requirement:current", "document:current", "document:current"];

const changeOf = (seeded: SeededRequest) => idOf("change", seeded.ids["per-ip-cap"] ?? "");

async function draftsOf(seeded: SeededRequest) {
  const changeId = changeOf(seeded);
  const document = await app.resolve(ChangesToken).document(changeId);
  const draft = await app.resolve(DurableDocsToken).draft(seeded.projectId, changeId);
  return { document, ops: draft?.ops ?? [] };
}

const summaryOf = (ops: Awaited<ReturnType<typeof draftsOf>>["ops"]) =>
  ops.map((o) => `${o.op} ${o.kind}`).toSorted();

const GATE_OPS = [
  "add glossary-term",
  "add requirement",
  "change requirement",
  "remove requirement",
];

async function scenarioNames(seeded: SeededRequest): Promise<string[]> {
  const { ops } = await draftsOf(seeded);
  return ops
    .flatMap((o) =>
      o.kind === "requirement" && o.op === "add" ? (o.content?.scenarios ?? []) : [],
    )
    .map((s) => s.name);
}

const requirementNamed = async (seeded: SeededRequest, op: "add" | "change") => {
  const { ops } = await draftsOf(seeded);
  for (const o of ops) {
    if (o.kind === "requirement" && o.op === op && o.content !== null) return o.content;
  }
  throw new Error(`no ${op} requirement`);
};

async function shapingOf(seeded: SeededRequest) {
  const found = await app.resolve(ShapingsToken).get(idOf("shaping", seeded.ids["shaping"] ?? ""));
  if (!found.ok) throw new Error(found.error.message);
  return found.value;
}

const changeNamesOf = async (seeded: SeededRequest) =>
  (await app.resolve(ChangesToken).listChanges(seeded.projectId)).map((c) => c.name);

const HEADER = {
  ask: "Which header is trusted?",
  whyNow: "The limiter needs the client address",
};
const HEADER_OPTIONS = [
  ["X-Real-IP", true],
  ["X-Forwarded-For", false],
];
const optionsOf = (view: Awaited<ReturnType<typeof viewOf>>) =>
  view.content.options.map((o) => [o.label, o.recommended]);

describe("seedRequest", () => {
  test.each([...REQUEST_SCENARIOS])(
    "%s: returns its ids and seeds again after a reset",
    async (scenario) => {
      const first = await seed(scenario);
      const about = scenario.startsWith("shaping-") ? "shaping" : "per-ip-cap";
      expect(Object.keys(first.ids)).toEqual(expect.arrayContaining(["request", about]));
      await resetFixtureState(app, fixtureHandles());
      const second = await seed(scenario);
      expect((await viewOf(second)).projectId).toBe(second.projectId);
    },
  );

  test("two scenarios seed side by side without a reset", async () => {
    const first = await seed("question");
    const second = await seed("gate");
    expect((await viewOf(first)).projectId).not.toBe((await viewOf(second)).projectId);
  });

  test("question", async () => {
    const seeded = await seed("question");
    const view = await viewOf(seeded);
    expect(view).toMatchObject({
      kind: "question",
      round: 1,
      asker: "fixture-asker",
      state: { stage: "open", awaitingRevision: false },
      subject: { kind: "change", changeId: seeded.ids["per-ip-cap"] },
      origin: { phaseId: "build", phaseKind: "build" },
      content: {
        ...HEADER,
        allowOwnAnswer: true,
        ifNotAnswered: { blocking: true, onLater: "The change waits" },
      },
    });
    expect(view.origin.sessionId).toBeUndefined();
    expect(optionsOf(view)).toEqual(HEADER_OPTIONS);
    expect(statusesOf(view)).toEqual(["requirement:current", "issue:current", "change:current"]);
    expect(view.claims.map((c) => [c.text, c.support, c.evidence.map((r) => r.kind)])).toEqual([
      ["Nginx sets X-Real-IP", "supported", ["requirement"]],
      ["X-Forwarded-For can be spoofed", "unsupported", []],
    ]);
    expect(view.evidence.slice(0, 2).map((e) => e.reference.id)).toEqual([
      (await citedCap(seeded)) as string,
      "12",
    ]);
    expect(await cardsOf(seeded)).toBe(1);
    expect(await waitingIds(seeded)).toEqual([requestIdOf(seeded)]);
  });

  test("not-blocking", async () => {
    const view = await viewOf(await seed("not-blocking"));
    expect(view.content).toMatchObject({
      ...HEADER,
      ifNotAnswered: { blocking: false, onLater: "The agent keeps X-Real-IP until then" },
    });
  });

  test("ship-gate: a change in ship citing the requirement, of a kind without a view", async () => {
    const seeded = await seed("ship-gate");
    const view = await viewOf(seeded);
    expect(view).toMatchObject({
      kind: "ship-gate",
      subject: { kind: "change", changeId: seeded.ids["per-ip-cap"] },
      origin: { phaseId: "ship", phaseKind: "ship" },
    });
    expect(statusesOf(view)).toEqual(["requirement:current"]);
    expect(view.content.options.map((o) => o.id)).toContain("approve");
  });

  test("plan-gate: a change in plan citing the requirement", async () => {
    const seeded = await seed("plan-gate");
    const view = await viewOf(seeded);
    expect(view).toMatchObject({
      kind: "plan-gate",
      subject: { kind: "change", changeId: seeded.ids["per-ip-cap"] },
      origin: { phaseId: "plan", phaseKind: "plan" },
    });
    expect(statusesOf(view)).toEqual(["requirement:current"]);
    expect(view.content.options.map((o) => o.id)).toContain("approve");
  });

  test("needs-notes", async () => {
    const view = await viewOf(await seed("needs-notes"));
    expect(view.kind).toBe("scope-decision");
    expect(view.content.options.map((o) => [o.label, o.requiresNotes])).toEqual([
      ["Fix it here", false],
      ["Skip the check", true],
    ]);
  });

  test("gate", async () => {
    const seeded = await seed("gate");
    const view = await viewOf(seeded);
    expect(view).toMatchObject({
      kind: "define-gate",
      round: 1,
      asker: "fixture-asker",
      state: { stage: "open", awaitingRevision: false },
      origin: { phaseId: "define", phaseKind: "specify" },
    });
    expect(statusesOf(view)).toEqual(GATE_EVIDENCE);
    expect(view.evidence[0]?.reference.id as string).toBe((await citedCap(seeded)) as string);
    const changeId = seeded.ids["per-ip-cap"] ?? "";
    expect(view.subject).toEqual({ kind: "change", changeId: idOf("change", changeId) });
    const changes = await app.resolve(ChangesToken).listChanges(view.projectId);
    expect(changes.find((c) => c.id === changeId)?.name).toBe("per-ip-cap");
  });

  test("gate-awaiting", async () => {
    const view = await viewOf(await seed("gate-awaiting"));
    expect(view).toMatchObject({ round: 1, state: { stage: "open", awaitingRevision: true } });
    expect(view.rounds.map((r) => [r.outcome, r.notes])).toEqual([
      ["changes-requested", "Split the scenario"],
    ]);
  });

  test("gate-round-2", async () => {
    const view = await viewOf(await seed("gate-round-2"));
    expect(view).toMatchObject({ round: 2, state: { stage: "open", awaitingRevision: false } });
    expect(view.rounds.map((r) => [r.round, r.outcome, r.notes])).toEqual([
      [1, "changes-requested", "Split the scenario"],
      [2, "open", undefined],
    ]);
  });

  test.each([
    "gate",
    "gate-awaiting",
    "gate-round-2",
    "define-gate",
    "define-gate-round-2",
  ] as const)(
    "%s: the gate holds a change document and drafts, cited at their versions",
    async (scenario) => {
      const seeded = await seed(scenario);
      const { document, ops } = await draftsOf(seeded);
      expect(Object.keys(document ?? {})).toEqual(
        expect.arrayContaining(["problem", "scope", "design"]),
      );
      expect(summaryOf(ops)).toEqual(GATE_OPS);
      expect(await scenarioNames(seeded)).toContain("Burst");
      expect(statusesOf(await viewOf(seeded))).toEqual(GATE_EVIDENCE);
    },
  );

  test("define-gate-round-2: round 1 commented the changed requirement", async () => {
    const seeded = await seed("define-gate-round-2");
    const view = await viewOf(seeded);
    expect(view.round).toBe(2);
    expect(view.rounds[0]?.comments).toEqual([
      {
        target: `requirement/${(await citedCap(seeded)) as string}`,
        label: "Per-IP cap",
        text: "Name the limit",
      },
    ]);
  });

  test("define-gate-large: 30 operations over 5 capabilities, chips in ten texts", async () => {
    const { ops } = await draftsOf(await seed("define-gate-large"));
    expect(ops).toHaveLength(30);
    expect(ops.filter((o) => o.kind === "capability")).toHaveLength(5);
    expect(ops.filter((o) => JSON.stringify(o.content).includes("@["))).toHaveLength(10);
  });

  test("define-gate-large: the issues its texts cite have stored copies", async () => {
    const { projectId } = await seed("define-gate-large");
    const cited = [200, 202, 204, 206, 208].map((number) => ({ kind: "issue" as const, number }));
    const found = await app.resolve(ForgeItemsToken).lookup(projectId, cited);
    expect(found.map((copy) => copy.status)).toEqual(cited.map(() => "known"));
  });

  test("shaping-review: the brief of a full review", async () => {
    const seeded = await seed("shaping-review");
    const view = await viewOf(seeded);
    expect(view).toMatchObject({ kind: "shaping-review", state: { stage: "open" } });
    const { brief, findings } = await shapingOf(seeded);
    expect(brief?.decisions).toEqual(["keep the default at 100"]);
    expect(brief?.changes.map((c) => [c.base, c.dependsOn])).toEqual([
      ["rate-limit", []],
      ["per-ip-cap", [{ proposed: 0 }]],
    ]);
    expect(brief?.changes[0]?.constraints).toHaveLength(1);
    expect(brief?.changes[0]?.openQuestions).toHaveLength(1);
    expect(brief?.amendments.map((a) => a.changeId as string)).toEqual([seeded.ids["add-login"]!]);
    expect(findings.map((f) => f.status)).toEqual(["confirmed"]);
    expect(await changeNamesOf(seeded)).not.toContain("rate-limit");
  });

  test("shaping-review-taken: a proposed name is already a change", async () => {
    expect(await changeNamesOf(await seed("shaping-review-taken"))).toContain("rate-limit");
  });

  test("shaping-review-no-change: the brief proposes no change", async () => {
    const { brief } = await shapingOf(await seed("shaping-review-no-change"));
    expect(brief).toMatchObject({ changes: [], noChangeReason: "already fixed by add-login" });
  });

  test("answered", async () => {
    const seeded = await seed("answered");
    const view = await viewOf(seeded);
    expect(view.state).toMatchObject({
      stage: "answered",
      answer: { optionId: "x-real-ip", notes: "behind Nginx" },
    });
    expect(view.thread.map((m) => m.author)).toEqual(["user", "agent"]);
    expect(await waitingIds(seeded)).toEqual([]);
  });

  test("withdrawn", async () => {
    const view = await viewOf(await seed("withdrawn"));
    expect(view.state).toMatchObject({ stage: "withdrawn", reason: "change abandoned" });
  });

  test("small", async () => {
    const view = await viewOf(await seed("small"));
    expect(view.kind).toBe("question");
    expect(view.content.evidence).toHaveLength(1);
    expect(view.content.briefing).toEqual([]);
  });

  test("large", async () => {
    const view = await viewOf(await seed("large"));
    expect({
      references: new Set(view.evidence.map((e) => e.reference.id)).size,
      current: view.evidence.filter((e) => e.status === "current").length,
      claims: view.claims.length,
      messages: view.thread.length,
      options: view.content.options.length,
    }).toEqual({ references: 20, current: 20, claims: 10, messages: 20, options: 5 });
  });
});

describe("driveRequest", () => {
  test("reply adds the asker's message", async () => {
    const seeded = await seed("question");
    await drive(seeded, { kind: "reply", text: "Our own Nginx" });
    expect((await viewOf(seeded)).thread.map((m) => [m.author, m.text])).toEqual([
      ["agent", "Our own Nginx"],
    ]);
  });

  test("revise changes the ask when one is given", async () => {
    const seeded = await seed("question");
    await drive(seeded, { kind: "revise", ask: "Which header wins?" });
    expect(await viewOf(seeded)).toMatchObject({
      revision: 2,
      content: { ask: "Which header wins?" },
    });
    await drive(seeded, { kind: "revise" });
    expect(await viewOf(seeded)).toMatchObject({
      revision: 3,
      content: { ask: "Which header wins?" },
    });
  });

  test("remove-option revises without the option", async () => {
    const seeded = await seed("question");
    await drive(seeded, { kind: "remove-option", optionId: "x-forwarded-for" });
    expect(optionsOf(await viewOf(seeded))).toEqual([["X-Real-IP", true]]);
  });

  test("edit-requirement gives the cited requirement a new version, every time", async () => {
    const seeded = await seed("question");
    const before = await viewOf(seeded);
    await drive(seeded, { kind: "edit-requirement" });
    const once = await viewOf(seeded);
    expect(statusesOf(once)[0]).toBe("requirement:changed");
    expect(once.contentVersion).not.toBe(before.contentVersion);
    await drive(seeded, { kind: "edit-requirement" });
    expect((await viewOf(seeded)).contentVersion).not.toBe(once.contentVersion);
  });

  test("answer closes the request and it stops waiting", async () => {
    const seeded = await seed("question");
    await drive(seeded, { kind: "answer", optionId: "x-forwarded-for" });
    expect((await viewOf(seeded)).state).toMatchObject({
      stage: "answered",
      answer: { optionId: "x-forwarded-for" },
    });
    expect(await waitingIds(seeded)).toEqual([]);
  });

  test("withdraw stores the reason", async () => {
    const seeded = await seed("question");
    await drive(seeded, { kind: "withdraw", reason: "no longer needed" });
    expect((await viewOf(seeded)).state).toMatchObject({
      stage: "withdrawn",
      reason: "no longer needed",
    });
  });

  test("edit-draft text rewrites the changed requirement and moves the content", async () => {
    const seeded = await seed("define-gate");
    const before = await viewOf(seeded);
    await drive(seeded, { kind: "edit-draft", edit: "text" });
    expect((await requirementNamed(seeded, "change")).text).toBe(
      "Each client IP SHALL be capped, answers cached. Retries count too.",
    );
    const after = await viewOf(seeded);
    expect(after.contentVersion).not.toBe(before.contentVersion);
    expect(statusesOf(after)[2]).toBe("document:changed");
  });

  test("edit-draft rename gives the changed requirement another name and text", async () => {
    const seeded = await seed("define-gate");
    await drive(seeded, { kind: "edit-draft", edit: "rename" });
    expect(await requirementNamed(seeded, "change")).toMatchObject({
      name: "Per-client cap",
      text: "Each client SHALL be capped, answers cached.",
    });
  });

  test("edit-draft remove-scenario drops Burst from the added requirement", async () => {
    const seeded = await seed("define-gate");
    await drive(seeded, { kind: "edit-draft", edit: "remove-scenario" });
    expect(await scenarioNames(seeded)).toEqual(["Retry after holds"]);
  });

  test("empty-draft removes every operation of the delta", async () => {
    const seeded = await seed("define-gate");
    await drive(seeded, { kind: "empty-draft" });
    expect((await draftsOf(seeded)).ops).toEqual([]);
  });

  test("retarget-reference changes only the issue a living text points to", async () => {
    const seeded = await seed("define-gate");
    await drive(seeded, { kind: "retarget-reference" });
    const living = await app.resolve(DurableDocsToken).living(seeded.projectId);
    const burst = living.find((i) => i.kind === "requirement" && i.content.name === "Burst");
    const written = (await draftsOf(seeded)).ops.find((o) => o.itemId === burst?.id);
    if (burst?.kind !== "requirement" || written?.kind !== "requirement") {
      throw new Error("no rewritten Burst");
    }
    const { text } = written.content ?? { text: "" };
    expect(plainText(text)).toBe(plainText(burst.content.text));
    expect(text).toBe(burst.content.text.replace("ref:issue/12@1", "ref:issue/13@1"));
    expect(text).not.toBe(burst.content.text);
  });

  test("merge closes the approved change and applies its delta", async () => {
    const seeded = await seed("define-gate");
    await drive(seeded, { kind: "answer", optionId: "approve" });
    await drive(seeded, { kind: "merge" });
    const change = await app.resolve(ChangesToken).get(changeOf(seeded));
    expect(change.ok && change.value.state).toMatchObject({
      stage: "closed",
      outcome: { kind: "merged" },
    });
    expect((await draftsOf(seeded)).ops).toEqual([]);
  });

  test("take-name creates a change of that name", async () => {
    const seeded = await seed("shaping-review");
    await drive(seeded, { kind: "take-name", name: "rate-limit" });
    expect(await changeNamesOf(seeded)).toContain("rate-limit");
  });

  test("a refused step throws the refusal", async () => {
    const seeded = await seed("withdrawn");
    let refusal = "";
    await drive(seeded, { kind: "reply", text: "late" }).catch((error: unknown) => {
      refusal = String(error);
    });
    expect(refusal).toContain("closed");
  });
});

describe("resetFixture", () => {
  test("no request, draft or message row is left; drafts of other dialogs stay", async () => {
    const seeded = await seed("answered");
    const drafts = app.resolve(DialogDraftsToken);
    await drafts.save(`request:${requestIdOf(seeded)}`, { notes: "half" });
    await drafts.save("change:kept", { notes: "kept" });
    await resetFixtureState(app, fixtureHandles());
    const db = app.resolve(StoreToken);
    for (const table of ["request", "request_round", "request_message"] as const) {
      expect({ table, rows: await db.selectFrom(table).selectAll().execute() }).toEqual({
        table,
        rows: [],
      });
    }
    const kept = await db.selectFrom("dialog_drafts").select("key").execute();
    expect(kept).toEqual([{ key: "change:kept" }]);
    await drafts.clear("change:kept");
  });
});

describe("requestRoundsOn", () => {
  test("reads the stored rounds with their notes", async () => {
    const seeded = await seed("gate-awaiting");
    const id = idOf("request", seeded.ids["request"] ?? "");
    expect(await requestRoundsOn(ports(), id)).toMatchObject([
      { round: 1, outcome: "changes-requested", notes: "Split the scenario", comments: [] },
    ]);
  });
});
