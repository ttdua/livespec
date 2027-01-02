import { afterEach, describe, expect, test } from "bun:test";
import { formatReference } from "@livespec/references";
import {
  ChangesToken,
  RequestsToken,
  UnitsToken,
  UserAnswersToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { idOf } from "@livespec/contracts";
import { GATE } from "./gate-support.ts";
import {
  answerOf,
  HeldVerify,
  openPlanGatesOf,
  planHarness,
  REQUIREMENT,
  runsEnded,
  SCENARIO,
  unitArg,
  type Planning,
} from "./plan-support.ts";
import { call, userAnswers } from "./support.ts";

const harness = planHarness();
afterEach(() => harness.cleanUp());

const write = async (w: Planning, names: readonly string[]) => {
  await answerOf(w, "write_plan", { units: names.map((name) => unitArg(name, w.requirementId)) });
  await runsEnded(w);
};

const requested = (w: Planning) => answerOf(w, "request_gate", GATE);

const versionsOf = async (w: Planning) => {
  const change = await w.app.resolve(ChangesToken).get(w.changeId);
  if (!change.ok) throw new Error(change.error.code);
  const { units } = await w.app.resolve(UnitsToken).listUnits(w.changeId);
  return { change: change.value.version, units };
};

describe("Plan gate request", () => {
  test("Plan gate cites the plan", async () => {
    const w = await harness.planning();
    await write(w, ["form", "api"]);

    const gate = await requested(w);

    expect(gate.round).toBe(1);
    expect(await openPlanGatesOf(w)).toHaveLength(1);
    const view = await userAnswers(w.app).view(String(gate.requestId));
    const { change, units } = await versionsOf(w);
    expect(view).toMatchObject({
      kind: "plan-gate",
      asker: w.s1,
      origin: { phaseId: "plan", phaseKind: "plan", iteration: 1 },
      content: { ifNotAnswered: { blocking: true, onLater: "It waits" } },
    });
    expect(view.evidence.map((e) => [formatReference(e.reference), e.status])).toEqual([
      [`ref:change/${w.changeId}@${change}`, "current"],
      [`ref:document/unit-plan%3A${w.changeId}@1`, "current"],
      ...units.map((u) => [`ref:unit/${u.id}@${u.version}`, "current"]),
    ]);
  });

  test("Unit added after the request", async () => {
    const w = await harness.planning();
    await write(w, ["form"]);
    const id = idOf("request", String((await requested(w)).requestId));
    const { contentVersion } = await userAnswers(w.app).view(id);

    await write(w, ["form", "api"]);

    expect((await userAnswers(w.app).view(id)).contentVersion).not.toBe(contentVersion);
    const approved = await w.app
      .resolve(UserAnswersToken)
      .answer(id, { optionId: "approve", contentVersion });
    expect(approved).toMatchObject({ ok: false, error: { code: "stale" } });
  });

  test("Plan is not ready", async () => {
    const verify = new HeldVerify();
    const w = await harness.planning({ verify });
    await answerOf(w, "write_plan", {
      units: [unitArg("form", w.requirementId, { scenarios: [] })],
    });

    const result = await call(w, "request_gate", GATE);

    expect(result).toMatchObject({
      outcome: "failed",
      code: "plan-not-ready",
      details: {
        messageFollows: true,
        issues: [
          {
            code: "coverage-gap",
            message: expect.stringContaining(`"${REQUIREMENT}" scenario "${SCENARIO}"`),
          },
          { code: "base-run-pending", message: "base run of form is still running" },
        ],
      },
    });
    expect(JSON.stringify(result)).not.toContain("bun test");
    expect(await openPlanGatesOf(w)).toEqual([]);
    await verify.endNext();
  });

  test("Phase left during the request", async () => {
    const w = await harness.planning();
    await write(w, ["form"]);
    const requests = w.app.resolve(RequestsToken);
    const open = requests.open;
    requests.open = async (raw) => {
      requests.open = open;
      const back = await w.app
        .resolve(ChangesToken)
        .returnToPhase(w.changeId, { phaseId: "define", reason: "again" }, "user");
      expect(back.ok).toBe(true);
      return open(raw);
    };

    const result = await call(w, "request_gate", GATE);

    expect(result).toMatchObject({ outcome: "failed", code: "phase-changed" });
    expect(await openPlanGatesOf(w)).toEqual([]);
  });

  test("Phase left while the open gate is revised", async () => {
    const w = await harness.planning();
    await write(w, ["form"]);
    await requested(w);
    const requests = w.app.resolve(RequestsToken);
    const revise = requests.revise;
    requests.revise = async (...args) => {
      requests.revise = revise;
      const back = await w.app
        .resolve(ChangesToken)
        .returnToPhase(w.changeId, { phaseId: "define", reason: "again" }, "user");
      expect(back.ok).toBe(true);
      return revise(...args);
    };

    const result = await call(w, "request_gate", GATE);

    expect(result).toMatchObject({ outcome: "failed", code: "phase-changed" });
    expect(await openPlanGatesOf(w)).toEqual([]);
  });

  test("Too many units", async () => {
    const w = await harness.planning();
    await write(
      w,
      Array.from({ length: 9 }, (_, i) => `unit-${i}`),
    );
    const reasons = await w.app.resolve(UnitsToken).planReview(w.changeId);
    expect(reasons.map(({ code }) => code)).toContain("too-many-units");

    await requested(w);

    expect(await openPlanGatesOf(w)).toHaveLength(1);
  });

  test("Next round of the Plan gate", async () => {
    const w = await harness.planning();
    await write(w, ["form"]);
    const first = await requested(w);
    await userAnswers(w.app).requestChanges(String(first.requestId), "Split it");

    await write(w, ["form", "api"]);

    expect(await requested(w)).toEqual({ requestId: first.requestId, round: 2 });
    expect(await openPlanGatesOf(w)).toMatchObject([{ id: first.requestId, round: 2 }]);
  });
});
