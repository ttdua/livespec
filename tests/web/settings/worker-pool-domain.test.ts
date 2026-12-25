import { describe, expect, test } from "bun:test";
import { CAPABILITY_TAGS, OPERATING_TRAITS } from "@livespec/contracts";
import {
  modelPatchOf,
  notUsedReason,
  SCORED_TAGS,
  type ModelValues,
} from "../../../apps/web/src/lib/features/settings/domain/worker-pool.ts";

const checked = { ok: true, at: new Date("2026-12-01T10:00:00Z") } as const;
const failed = { ...checked, ok: false, code: "timeout", message: "no answer" } as const;
const agent = { enabled: true, lastCheck: checked };
const model = { available: true, enabled: true, tier: "deep" } as const;

describe("notUsedReason", () => {
  test("a model with nothing against it has no reason", () => {
    expect(notUsedReason(agent, model)).toBeNull();
  });

  test("each reason on its own", () => {
    expect(notUsedReason({ ...agent, enabled: false }, model)).toBe("runtime-off");
    expect(notUsedReason({ ...agent, lastCheck: failed }, model)).toBe("check-failed");
    expect(notUsedReason({ enabled: true }, model)).toBe("not-checked");
    expect(notUsedReason(agent, { ...model, available: false })).toBe("not-offered");
    expect(notUsedReason(agent, { ...model, enabled: false })).toBe("disabled");
    expect(notUsedReason(agent, { available: true, enabled: true })).toBe("no-tier");
  });

  test("the runtime being off comes before a missing tier", () => {
    expect(notUsedReason({ ...agent, enabled: false }, { available: true, enabled: true })).toBe(
      "runtime-off",
    );
  });
});

const shown: ModelValues = {
  enabled: true,
  tier: "broad",
  sessionLimit: null,
  breaksCache: null,
  scores: { backend: 0.4 },
};

const patch = (over: Partial<ModelValues>, from: ModelValues = shown) =>
  modelPatchOf(from, { ...from, ...over });

describe("modelPatchOf", () => {
  test("score fields are indexed by tags, then traits", () => {
    expect(SCORED_TAGS).toEqual([...CAPABILITY_TAGS, ...OPERATING_TRAITS]);
  });

  test("only a changed value is sent, so the tier keeps its source", () => {
    expect(patch({ tier: "broad", sessionLimit: 3 })).toEqual({
      ok: true,
      value: { sessionLimit: 3 },
    });
  });

  test("every changed value is sent", () => {
    expect(patch({ enabled: false, tier: null, breaksCache: false })).toEqual({
      ok: true,
      value: { enabled: false, tier: null, breaksCache: false },
    });
  });

  test("only the changed score is sent", () => {
    const from = { ...shown, scores: { backend: 0.4, frontend: 0.2 } };
    expect(patch({ scores: { backend: 0.9, frontend: 0.2 } }, from)).toEqual({
      ok: true,
      value: { scores: { backend: 0.9 } },
    });
  });

  test("an emptied limit clears it", () => {
    expect(patch({ sessionLimit: null }, { ...shown, sessionLimit: 3 })).toEqual({
      ok: true,
      value: { sessionLimit: null },
    });
  });

  test("nothing changed sends nothing", () => {
    expect(patch({})).toEqual({ ok: true, value: {} });
  });

  test("an emptied score is refused on its field", () => {
    expect(patch({ scores: {} })).toEqual({
      ok: false,
      error: [{ path: ["scores", "5", "value"], message: "Use a number from 0 to 1." }],
    });
  });

  test("a score that had no value may stay empty", () => {
    expect(patch({}, { ...shown, scores: {} })).toEqual({ ok: true, value: {} });
  });
});
