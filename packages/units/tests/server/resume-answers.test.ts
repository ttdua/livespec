import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type RequestId } from "@livespec/contracts";
import { attachUnitsLifecycle } from "../../src/server/lifecycle.ts";
import { createUnitsService } from "../../src/server/units-service.ts";
import { CHANGE, changeInfo } from "../testing/builders.ts";
import {
  answered,
  must,
  planInBuild,
  round,
  SESSION,
  setupUnits,
  stuckUnits,
  type Harness,
} from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupUnits();
});
afterEach(async () => {
  await h.dispose();
});

const unitNamed = async (name: string) =>
  (await h.service.listUnits(CHANGE)).units.find((u) => u.name === name);
const statusOf = async (name: string) => (await unitNamed(name))?.status;

const stuckRequest = (index: number): RequestId => {
  const raised = h.requests.stuck[index];
  if (raised === undefined) throw new Error("no stuck request");
  return raised.id;
};

/** Stuck units whose requests were all answered `continue` unseen. */
async function missedContinues(...names: string[]) {
  const ids = await stuckUnits(h, ...names);
  for (const [index] of names.entries()) h.answers.answer(stuckRequest(index), "continue");
  return ids;
}

const warnings = () => h.logger.logs.filter((log) => log.level === "warn");

const pendingResume = {
  kind: "units.resume",
  state: "pending",
  consecutive_failures: 0,
} as const;

/** Makes the next call of `limits.of` throw. */
function failNextLimits(): void {
  const of = h.limits.of.bind(h.limits);
  h.limits.of = async () => {
    h.limits.of = of;
    throw new Error("limits down");
  };
}

describe("resumeAnswers", () => {
  test("Missed continue restarts the budget at the next start", async () => {
    const [form] = await missedContinues("form");

    await h.service.resumeAnswers();

    const restarted = await unitNamed("form");
    expect(restarted?.status).not.toBe("stuck");
    expect(restarted?.stuckRequestId).toBeUndefined();
    expect(h.answers.calls).toHaveLength(1);
    await round(h, form!, "form", "red");
    const finishes = (await h.repo().receipts(CHANGE)).filter((r) => r.kind === "finish");
    expect(finishes.at(-1)?.round).toBe(1);
  });

  test("Applying twice restarts once", async () => {
    await missedContinues("form");
    const before = h.unitsChanged().length;

    await h.service.resumeAnswers();
    await h.service.resumeAnswers();

    expect(h.unitsChanged()).toHaveLength(before + 1);
  });

  test("an answer the event applied is not applied again", async () => {
    await missedContinues("form");
    const before = h.unitsChanged().length;
    const stop = attachUnitsLifecycle(h.bus, h.service, h.deps);
    await h.bus.publish([answered(stuckRequest(0), "continue")]);
    stop();

    await h.service.resumeAnswers();

    expect(h.unitsChanged()).toHaveLength(before + 1);
  });

  test("an event and the recovery at once restart the budget once", async () => {
    await missedContinues("form");
    const before = h.unitsChanged().length;
    const stop = attachUnitsLifecycle(h.bus, h.service, h.deps);

    await Promise.all([
      h.bus.publish([answered(stuckRequest(0), "continue")]),
      h.service.resumeAnswers(),
    ]);
    stop();
    await h.runEffects();

    expect(h.unitsChanged()).toHaveLength(before + 1);
    expect(await statusOf("form")).not.toBe("stuck");
  });

  test("Missed amendment answers are applied", async () => {
    await planInBuild(h, "form", "api");
    const ask = (unitName: string) =>
      h.service.requestAmendment(
        CHANGE,
        { op: "drop", unitName, reason: "not needed" },
        { sessionId: SESSION },
      );
    const api = must(await ask("api"));
    const form = must(await ask("form"));
    h.answers.answer(api.requestId, "approve");
    h.answers.withdraw(form.requestId);

    await h.service.resumeAnswers();

    const states = (await h.repo().amendments(CHANGE)).map((a) => [a.unitName, a.state]);
    expect(states).toEqual([
      ["api", "applied"],
      ["form", "rejected"],
    ]);
    expect((await ask("form")).ok).toBe(true);
  });

  test("Stop, withdrawal and open requests change nothing", async () => {
    await stuckUnits(h, "form", "api", "cli");
    h.answers.answer(stuckRequest(0), "stop");
    h.answers.withdraw(stuckRequest(1));
    const before = await h.repo().units(CHANGE);
    const versions = h.unitsChanged().length;

    await h.service.resumeAnswers();

    expect(await h.repo().units(CHANGE)).toEqual(before);
    expect(h.unitsChanged()).toHaveLength(versions);
    expect(await h.effects()).toEqual([]);
  });

  test("Closed change is left alone", async () => {
    await missedContinues("form");
    const versions = h.unitsChanged().length;
    h.setChange(changeInfo({ stage: "closed" }));

    await h.service.resumeAnswers();

    expect(h.unitsChanged()).toHaveLength(versions);
    expect(h.answers.calls).toEqual([]);
  });

  test("a change that cannot be read does not stop the others", async () => {
    await missedContinues("form", "api");
    const get = h.changeFacts.get.bind(h.changeFacts);
    h.changeFacts.get = async () => {
      h.changeFacts.get = get;
      throw new Error("changes down");
    };

    await h.service.resumeAnswers();

    expect(await statusOf("form")).toBe("stuck");
    expect(await statusOf("api")).not.toBe("stuck");
    expect(warnings().map((log) => log.fields)).toEqual([
      { changeId: CHANGE, requestId: stuckRequest(0), code: "change-unread", errorName: "Error" },
    ]);
    expect(await h.effects()).toEqual([pendingResume]);
  });

  test("Unreadable outcomes do not stop the start", async () => {
    await missedContinues("form");
    const outcomes = h.answers.outcomes.bind(h.answers);
    h.answers.outcomes = async () => {
      h.answers.outcomes = outcomes;
      throw new Error("requests down");
    };

    await h.service.resumeAnswers();

    expect(warnings().map((log) => log.fields)).toEqual([
      { code: "answers-unread", errorName: "Error" },
    ]);
    expect(await h.effects()).toEqual([pendingResume]);
    await h.runEffects();
    expect(await statusOf("form")).not.toBe("stuck");
  });

  test("unreadable awaited requests do not stop the start", async () => {
    await missedContinues("form");
    const service = createUnitsService({
      ...h.deps,
      repos: (db) => ({
        ...h.deps.repos(db),
        awaitedRequests: async () => {
          throw new Error("units down");
        },
      }),
    });

    await service.resumeAnswers();

    expect(warnings().map((log) => log.fields)).toEqual([
      { code: "answers-unread", errorName: "Error" },
    ]);
    expect(await h.effects()).toEqual([pendingResume]);
    await h.runEffects();
    expect(await statusOf("form")).not.toBe("stuck");
  });

  test("Unknown request is skipped", async () => {
    await stuckUnits(h, "form");
    await h.repo().putUnits(
      (await h.repo().units(CHANGE)).map((u) => ({
        ...u,
        stuckRequestId: idOf("request", "gone"),
      })),
    );
    const logs = h.logger.logs.length;

    await h.service.resumeAnswers();

    expect(await statusOf("form")).toBe("stuck");
    expect(h.logger.logs).toHaveLength(logs);
    expect(await h.effects()).toEqual([]);
  });

  test("Failed handler is applied without a restart", async () => {
    await missedContinues("form");
    const stop = attachUnitsLifecycle(h.bus, h.service, h.deps);
    failNextLimits();

    const report = await h.bus.publish([answered(stuckRequest(0), "continue")]);
    stop();

    expect(report.failures).toEqual([]);
    expect(warnings().map((log) => log.fields)).toEqual([
      { requestId: stuckRequest(0), code: "answer-failed", errorName: "Error" },
    ]);
    expect(await h.effects()).toEqual([pendingResume]);
    await h.runEffects();
    expect(await statusOf("form")).not.toBe("stuck");
  });

  test("One failing answer does not stop the others", async () => {
    await missedContinues("form", "api");
    failNextLimits();

    await h.service.resumeAnswers();

    expect(await statusOf("form")).toBe("stuck");
    expect(await statusOf("api")).not.toBe("stuck");
    expect(await h.effects()).toEqual([pendingResume]);
    await h.runEffects();
    expect(await statusOf("form")).not.toBe("stuck");
  });

  test("the effect fails while an answer still fails", async () => {
    await missedContinues("form");
    h.limits.of = async () => {
      throw new Error("limits down");
    };

    await h.service.resumeAnswers();
    await h.runEffects();

    expect(await h.effects()).toEqual([{ ...pendingResume, consecutive_failures: 1 }]);
    const stored = await h.store.db.selectFrom("store_effects").select("last_error").execute();
    expect(stored).toEqual([{ last_error: "answers not applied: 1" }]);
  });
});
