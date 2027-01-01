import { afterEach, describe, expect, test } from "bun:test";
import type { RequestId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import type { Unit } from "@livespec/units";
import { until } from "../support/sessions.ts";
import {
  ChangesToken,
  ProjectsToken,
  RequestsToken,
  StoreToken,
  UnitsToken,
  UserAnswersToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { beforeNextTransaction } from "./support/before-transaction.ts";
import {
  changeInPlan,
  setup,
  unstartedApp,
  VERIFY,
  writeForm,
  type World,
} from "./support/units-world.ts";

const opened: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const dispose of opened.splice(0).toReversed()) await dispose();
});

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

type Classified = Parameters<typeof writeForm>[3];

/** A change in `plan` with the plan of unit `form`, in a project that asks on escalation. */
async function planned(options: Parameters<typeof setup>[0] = {}, classified: Classified = {}) {
  const w = await setup({ planGate: "escalating", ...options });
  opened.push(() => w.dispose());
  const projects = w.app.resolve(ProjectsToken);
  const project = must(await projects.get(w.projectId));
  must(
    await projects.changeSettings(w.projectId, project.settings.version, {
      planGate: "on-escalation",
    }),
  );
  const { changeId, requirementId } = await changeInPlan(w);
  await writeForm(w, changeId, requirementId, classified);
  return { w, changeId, requirementId };
}

type Planned = Awaited<ReturnType<typeof planned>>;

const unitsOf = async ({ w, changeId }: Planned): Promise<readonly Unit[]> =>
  (await w.app.resolve(UnitsToken).listUnits(changeId)).units;

/** Opens the Plan gate citing the change and every unit, and reads it as the user does. */
async function openGate(p: Planned) {
  const { w, changeId } = p;
  const change = must(await w.app.resolve(ChangesToken).get(changeId));
  const units = await unitsOf(p);
  const asker = await w.app.resolve(ChangesToken).mainSession(changeId);
  if (asker === undefined) throw new Error("no main session");
  const { id } = must(
    await w.app.resolve(RequestsToken).open({
      projectId: w.projectId,
      kind: "plan-gate",
      subject: { kind: "change", changeId },
      origin: { phaseId: "plan", phaseKind: "plan", iteration: 1 },
      asker,
      content: {
        ask: "Approve the plan?",
        whyNow: "The plan is written",
        evidence: [
          { kind: "change", id: changeId, version: change.version },
          ...units.map((u) => ({ kind: "unit" as const, id: u.id, version: u.version })),
        ],
        ifNotAnswered: { blocking: true, onLater: "It waits" },
      },
    }),
  );
  return { id, contentVersion: await versionOf(w, id) };
}

const viewOf = async (w: World, id: RequestId) => must(await w.app.resolve(RequestsToken).get(id));
const versionOf = async (w: World, id: RequestId) => (await viewOf(w, id)).contentVersion;

const approve = (w: World, gate: { id: RequestId; contentVersion: string }, proposal?: unknown) =>
  w.app.resolve(UserAnswersToken).answer(gate.id, {
    optionId: "approve",
    contentVersion: gate.contentVersion,
    ...(proposal === undefined ? {} : { proposal }),
  });

const rewrite = ({ w, changeId, requirementId }: Planned, verify = VERIFY) =>
  w.app.resolve(UnitsToken).writePlan(
    changeId,
    [
      {
        name: "form",
        difficulty: "low",
        covers: [requirementId],
        scenarios: [{ requirementId, name: "Over cap" }],
        files: ["src/form.ts", "src/other.ts"],
        depends: [],
        verify,
      },
    ],
    { actor: "agent" },
  );

const next = ({ w, changeId }: Planned, app: Scope = w.app) =>
  app.resolve(ChangesToken).nextPhase(changeId, "user");

const phaseOf = async ({ w, changeId }: Planned) => {
  const { state } = must(await w.app.resolve(ChangesToken).get(changeId));
  return state.stage === "started" ? state.phase.phaseId : state.stage;
};

describe("Plan gate wiring", () => {
  test("Plan written during an approval in the app", async () => {
    const p = await planned();
    const gate = await openGate(p);
    let written = false;
    beforeNextTransaction(p.w.app.resolve(StoreToken), async () => {
      must(await rewrite(p));
      written = true;
    });

    const result = await approve(p.w, gate);

    expect(written).toBe(true);
    expect(result.ok ? "ok" : result.error.code).toBe("stale");
    expect((await viewOf(p.w, gate.id)).state).toEqual({ stage: "open", awaitingRevision: false });
    expect((await unitsOf(p))[0]?.contract.files).toEqual(["src/form.ts", "src/other.ts"]);
  });

  test("Approval during a plan write in the app", async () => {
    const p = await planned();
    const gate = await openGate(p);
    let approved = false;
    beforeNextTransaction(p.w.app.resolve(StoreToken), async () => {
      must(await approve(p.w, gate));
      approved = true;
    });

    const written = await rewrite(p);

    expect(approved).toBe(true);
    expect(written.ok ? "ok" : written.error.code).toBe("gate-approved");
    must(await next(p));
    expect(await phaseOf(p)).toBe("build");
    expect((await unitsOf(p))[0]?.contract.files).toEqual(["src/form.ts"]);
  });

  test("Escalated by a unit", async () => {
    const p = await planned({}, { tags: ["security-review"] });

    const refused = await next(p);
    expect(refused.ok ? "moved" : refused.error).toMatchObject({
      code: "phase-incomplete",
      details: { issues: [{ source: "gate" }] },
    });

    must(await approve(p.w, await openGate(p)));
    must(await next(p));
    expect(await phaseOf(p)).toBe("build");
  });

  test("Not escalated", async () => {
    const p = await planned();

    must(await next(p));

    expect(await phaseOf(p)).toBe("build");
    expect(await p.w.app.resolve(RequestsToken).listWaiting(p.w.projectId)).toEqual([]);
  });

  test("the escalation is read whichever service the container builds first", async () => {
    const p = await planned({}, { tags: ["security-review"] });
    const firsts: readonly ((app: Scope) => unknown)[] = [
      (app) => app.resolve(ChangesToken),
      (app) => app.resolve(UnitsToken),
      (app) => app.resolve(RequestsToken),
      (app) => app.resolve(UserAnswersToken),
    ];
    for (const first of firsts) {
      const app = unstartedApp(p.w);
      opened.push(() => app.dispose());
      first(app);
      expect(must(await app.resolve(ChangesToken).phaseGate(p.changeId)).required).toBe(true);
    }
  });
});

describe("the plan approval of the app", () => {
  test("applies the edits with the answer and tells the asker", async () => {
    const p = await planned();
    const gate = await openGate(p);
    const unit = (await unitsOf(p))[0];
    if (unit === undefined) throw new Error("no unit");

    must(
      await approve(p.w, gate, [
        { unit: unit.id, difficulty: "high", tags: [], buildMode: unit.classification.buildMode },
      ]),
    );

    expect((await unitsOf(p))[0]?.classification.difficulty).toBe("high");
    const effects = await p.w.app
      .resolve(StoreToken)
      .selectFrom("store_effects")
      .select("payload")
      .where("kind", "=", "requests.input")
      .execute();
    expect(effects.map((e) => e.payload)).toEqual([
      expect.stringContaining("Chose: Approve\\nform: Difficulty: high"),
    ]);
  });

  test("refuses a plan that cannot be built and leaves the gate open", async () => {
    const p = await planned();
    const { w } = p;
    w.verify.outcome = "green";
    must(await rewrite(p, "bun test src/other.test.ts"));
    await until(async () => {
      const { units } = await w.app.resolve(UnitsToken).listUnits(p.changeId);
      return units[0]?.baseRun.state === "finished";
    }, "base run finished");
    const gate = await openGate(p);

    const result = await approve(w, gate);

    expect(result.ok ? "ok" : result.error).toMatchObject({
      code: "gate-conditions-unmet",
      details: { code: "plan-not-ready" },
    });
    const nested = result.ok ? undefined : (result.error.details?.details as { issues?: unknown });
    expect(nested?.issues).toEqual([expect.objectContaining({ code: "green-on-base" })]);
    expect((await viewOf(w, gate.id)).state).toEqual({ stage: "open", awaitingRevision: false });
  });

  test("finds the base run of a command the runner stored redacted", async () => {
    const p = await planned({ knownSecrets: () => ["form.test"] });
    const runs = await p.w.app
      .resolve(StoreToken)
      .selectFrom("verify_runs")
      .select("command")
      .execute();
    expect(runs.map((r) => r.command)).not.toContain(VERIFY);

    const result = await approve(p.w, await openGate(p));

    expect(result.ok ? "ok" : result.error).toBe("ok");
  });
});
