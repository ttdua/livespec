import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CHANGE, UNIT } from "../testing/builders.ts";
import {
  F1,
  F2,
  IN_REVIEW,
  PIN,
  dispatchVerifier,
  patchFinding,
  reviewState,
  subagents,
  taskOfSubagent,
  withFindings,
  withPack,
} from "./review-support.ts";
import { codeOf, modelOf, must, type Loop } from "./test-support.ts";

describe("Dispatching a verifier", () => {
  test("Verifier for a finding", async () => {
    const h = await withFindings();
    const { sessionId } = must(await dispatchVerifier(h, [F1]));
    expect(subagents(h)).toHaveLength(1);
    expect(subagents(h)[0]).toMatchObject({
      id: sessionId,
      taskId: `verify:${sessionId}`,
      role: "verifier",
      cwd: `/work/${CHANGE}`,
      work: { kind: "verifier" },
      brief: { kind: "verifier", target: "Password is logged", scope: "src/form.ts:12" },
    });
    const text = await taskOfSubagent(h);
    expect(text).toContain('<data source="finding">');
    expect(text).toContain("Location: src/form.ts:12");
    expect(text).toContain("Evidence: console.log(password)");
    expect(text).toContain("Suggested fix: remove the log");
    expect((await h.repo.review(sessionId))?.state).toEqual({ kind: "running", reminded: false });
    await h.dispose();
  });

  test("the dispatch keeps the head of the change", async () => {
    const h = await withFindings();
    h.git.headSha = "head-7";
    const { sessionId } = must(await dispatchVerifier(h, [F1]));
    expect((await h.repo.review(sessionId))?.work).toEqual({
      kind: "verifier",
      findingIds: [F1],
      headSha: "head-7",
    });
    await h.dispose();
  });

  test("the verifier's work names the model that built the change", async () => {
    const h = await withFindings();
    h.units.patch(UNIT, { buildMode: "inline" });
    h.sessions.main = modelOf("main-model");
    must(await dispatchVerifier(h, [F1]));
    expect(subagents(h)[0]?.work).toMatchObject({ implementerModel: modelOf("main-model") });
    await h.dispose();
  });

  test("the pack gives the verifier its skills and its pin", async () => {
    const h = await withFindings();
    withPack(h, "verifier");
    must(await dispatchVerifier(h, [F1]));
    expect(h.pack.contexts).toEqual([[CHANGE, "verifier"]]);
    expect(h.pack.pins).toEqual([[CHANGE]]);
    expect(subagents(h)[0]?.pack).toEqual(PIN);
    const text = await taskOfSubagent(h);
    expect(text).toContain("verifier-checklist");
    expect(text).toContain("/skills/verifier/SKILL.md");
    await h.dispose();
  });

  test("Closed finding", async () => {
    const h = await withFindings();
    patchFinding(h, F2, { open: false });
    const refused = await dispatchVerifier(h, [F1, F2]);
    expect(refused.ok ? undefined : refused.error).toMatchObject({
      code: "finding-not-open",
      details: { findingIds: [F2] },
    });
    expect(subagents(h)).toEqual([]);
    expect(await h.repo.reviewsOfChange(CHANGE)).toEqual([]);
    await h.dispose();
  });

  test("every finding that is not open is named", async () => {
    const h = await withFindings();
    patchFinding(h, F2, { open: false });
    const unknown = idOf("finding", "f-9");
    const refused = await dispatchVerifier(h, [F2, F1, unknown]);
    expect(refused.ok ? undefined : refused.error.details).toEqual({ findingIds: [F2, unknown] });
    await h.dispose();
  });

  const twentyOne = Array.from({ length: 21 }, (_, i) => idOf("finding", `f-${i}`));

  test.each([
    ["no finding", []],
    ["more than 20 findings", twentyOne],
    ["a repeated id", [F1, F1]],
  ])("%s gives invalid-findings", async (_, findingIds) => {
    const h = await withFindings();
    expect(codeOf(await dispatchVerifier(h, findingIds))).toBe("invalid-findings");
    expect(subagents(h)).toEqual([]);
    await h.dispose();
  });

  test.each([
    ["change-not-active", { stage: "not-started" }],
    ["change-paused", { paused: true }],
    ["wrong-phase", { phase: { id: "plan", kind: "plan", iteration: 1 } }],
  ] as const)("%s opens no session", async (code, change) => {
    const h = await withFindings();
    h.setChange({ ...IN_REVIEW, ...change });
    expect(codeOf(await dispatchVerifier(h, [F1]))).toBe(code);
    expect(subagents(h)).toEqual([]);
    await h.dispose();
  });

  test("a session that cannot be opened is session-unavailable", async () => {
    const h = await withFindings();
    h.sessions.faults.refuse("open", "unavailable");
    expect(codeOf(await dispatchVerifier(h, [F1]))).toBe("session-unavailable");
    expect((await h.repo.reviewsOfChange(CHANGE)).map((d) => d.state.kind)).toEqual(["cancelled"]);
    expect(await h.mainInputs()).toEqual([]);
    await h.dispose();
  });

  test("a verification that was never opened is not reported as done", async () => {
    const h = await withFindings();
    h.sessions.faults.refuse("open", "unavailable");
    const release = h.sessions.holdChain("open");
    const dispatching = dispatchVerifier(h, [F1, F2]);
    await h.turns();
    patchFinding(h, F1, { open: false });
    patchFinding(h, F2, { open: false });
    release();
    expect(codeOf(await dispatching)).toBe("session-unavailable");
    expect((await h.repo.reviewsOfChange(CHANGE)).map((d) => d.state.kind)).toEqual(["cancelled"]);
    expect(await h.mainInputs()).toEqual([]);
    await h.dispose();
  });

  test("an unopened verification that keeps failing is cancelled, not done", async () => {
    const h = await withFindings();
    h.sessions.faults.refuse("open", "unavailable");
    h.sessions.faults.fail("ofTask", 5);
    const { sessionId } = await dispatchRefused(h);
    patchFinding(h, F1, { open: false });
    patchFinding(h, F2, { open: false });
    expect(await reviewState(h, sessionId)).toEqual({ kind: "opening" });
    for (let retry = 0; retry < 3; retry++) {
      h.timers.runPending();
      await h.idle();
    }
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "internal-error",
    });
    expect((await h.mainInputs()).map((i) => i.text)).toEqual([
      "Verification was cancelled: internal-error.",
    ]);
    await h.dispose();
  });
});

async function dispatchRefused(h: Loop) {
  expect(codeOf(await dispatchVerifier(h, [F1, F2]))).toBe("session-unavailable");
  const [dispatch] = await h.repo.reviewsOfChange(CHANGE);
  if (dispatch === undefined) throw new Error("no dispatch");
  return dispatch;
}
