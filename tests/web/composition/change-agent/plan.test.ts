import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { parseReference } from "@livespec/references";
import { requirement } from "../../../../apps/web/src/lib/features/dev-fixture/server/specs-seed.ts";
import { UnitsToken } from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { answerOf, planHarness, REQUIREMENT, SCENARIO, unitArg } from "./plan-support.ts";
import { call, livingItem } from "./support.ts";

const harness = planHarness();
afterEach(() => harness.cleanUp());

describe("Plan tool", () => {
  test("Plan written", async () => {
    const w = await harness.planning();

    const written = await answerOf(w, "write_plan", {
      units: [
        unitArg("form", w.requirementId, { buildMode: "subagent" }),
        unitArg("api", w.requirementId, { scenarios: [] }),
      ],
    });

    expect(written).toMatchObject({
      units: [
        { name: "form", tags: [], buildMode: "subagent", proposedBy: "main-agent" },
        { name: "api", tags: [], proposedBy: expect.stringMatching(/rules|decider/) },
      ],
      gaps: [],
      messageFollows: expect.any(Boolean),
      reference: `ref:document/unit-plan%3A${w.changeId}@1`,
    });
    expect(parseReference(String(written.reference)).ok).toBe(true);
  });

  test("a scenario no unit covers is named by requirement and name", async () => {
    const w = await harness.planning();

    const written = await answerOf(w, "write_plan", {
      units: [unitArg("form", w.requirementId, { scenarios: [] })],
    });

    expect(written.gaps).toEqual([{ requirement: REQUIREMENT, scenario: SCENARIO }]);
  });

  test("Requirement found by search", async () => {
    const w = await harness.planning();
    const capability = await livingItem(w, "capability", {
      name: "sessions",
      purpose: "Keeps sessions.",
      paths: ["src/sessions/**"],
    });
    const living = await livingItem(
      w,
      "requirement",
      requirement(capability, "Idle sessions expire", "Sessions SHALL expire."),
    );
    const found = await call(w, "search_project", { query: "Idle sessions expire" });
    if (found.outcome !== "ok") throw new Error(JSON.stringify(found));
    const hits: { kind: string; id: string }[] = JSON.parse(JSON.stringify(found.data));
    const hit = hits.find((item) => item.kind === "requirement");
    expect(hit?.id).toBe(living);

    await answerOf(w, "write_plan", {
      units: [
        unitArg("form", w.requirementId, {
          covers: [w.requirementId, String(hit?.id)],
        }),
      ],
    });

    const { units } = await w.app.resolve(UnitsToken).listUnits(w.changeId);
    expect(units[0]?.contract.covers).toEqual([idOf("doc", w.requirementId), living]);
  });

  test("Invalid plan names every issue", async () => {
    const w = await harness.planning();

    const result = await call(w, "write_plan", {
      units: [
        unitArg("form", w.requirementId, { verify: "bun test\nbun lint" }),
        unitArg("api", w.requirementId, { depends: ["gone"] }),
      ],
    });

    expect(result).toMatchObject({
      outcome: "failed",
      code: "invalid-plan",
      details: { issues: [{ path: "0.verify" }, { path: "1.depends.0" }] },
    });
    expect(await answerOf(w, "get_status", {})).toMatchObject({ units: [] });
  });
});
