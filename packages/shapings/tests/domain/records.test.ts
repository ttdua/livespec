import { describe, expect, test } from "bun:test";
import type { Decision } from "../../src/domain/decision.ts";
import { decideRecordProgress } from "../../src/domain/records.ts";
import { active, approved, declined, facts, inReview, queued } from "./testkit.ts";

const code = (d: Decision): string => (d.ok ? "ok" : d.error.code);

describe("decideRecordProgress", () => {
  test("an active Shaping gets one progress step and one progress event", () => {
    const d = decideRecordProgress(active(), "  surveyed the rate limiter ", facts("agent"));
    expect(d.ok && d.value.steps).toEqual([
      expect.objectContaining({
        kind: "progress",
        detail: "surveyed the rate limiter",
        actor: "agent",
      }),
    ]);
    expect(d.ok && d.value.events).toEqual([
      expect.objectContaining({
        type: "shaping.step-recorded",
        payload: { shapingId: active().id, step: "progress" },
      }),
    ]);
    expect(d.ok && d.value.shaping.version).toBe(2);
  });

  test("the actor comes from the facts", () => {
    const d = decideRecordProgress(active(), "x", facts("application"));
    expect(d.ok && d.value.steps[0]?.actor).toBe("application");
  });

  test("allowed while the brief is in review", () => {
    expect(code(decideRecordProgress(inReview(), "x", facts("agent")))).toBe("ok");
  });

  test("refusals by stage come before text checks", () => {
    const run = (s: Parameters<typeof decideRecordProgress>[0]) =>
      code(decideRecordProgress(s, "   ", facts("agent")));
    expect(run(queued())).toBe("shaping-queued");
    expect(run(approved())).toBe("shaping-closed");
    expect(run(declined())).toBe("shaping-closed");
    expect(run(active())).toBe("invalid-shaping");
  });

  test.each(["   ", "a\nb", "x".repeat(201)])("invalid text %#", (text) => {
    const d = decideRecordProgress(active(), text, facts("agent"));
    expect(!d.ok && d.error.code).toBe("invalid-shaping");
    expect(!d.ok && d.error.details).toMatchObject({ issues: [{ path: "text" }] });
  });

  test("200 characters are accepted", () => {
    expect(code(decideRecordProgress(active(), "x".repeat(200), facts("agent")))).toBe("ok");
  });
});
