import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CHANGE, rawUnit } from "../testing/builders.ts";
import { must, planInBuild, setupUnits, SESSION, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupUnits();
});
afterEach(async () => {
  await h.dispose();
});

const {
  name: _name,
  difficulty: _difficulty,
  ...contract
} = rawUnit("form", {
  verify: "bun test form-v2.test.ts",
});
const edit = { op: "edit", unitName: "form", contract, reason: "the test moved" };
const ask = (raw: unknown) => h.service.requestAmendment(CHANGE, raw, { sessionId: SESSION });

describe("requestAmendment", () => {
  test("opens one request about the unit and stores the amendment pending", async () => {
    const [form] = await planInBuild(h, "form", "api");
    const before = (await h.repo().plan(CHANGE))?.version ?? 0;
    const amendment = must(await ask(edit));
    expect(h.requests.amendments).toEqual([
      {
        projectId: (await h.repo().plan(CHANGE))!.projectId,
        changeId: CHANGE,
        unitId: form!,
        unitName: "form",
        op: "edit",
        reason: "the test moved",
        sessionId: SESSION,
        key: `amend:${CHANGE}:form:1`,
        id: amendment.requestId,
      },
    ]);
    expect(amendment).toMatchObject({ unitName: "form", op: "edit", state: "pending" });
    expect(await h.repo().amendments(CHANGE)).toEqual([amendment]);
    expect(h.unitsChanged().at(-1)).toBe(before + 1);
    const view = await h.service.listUnits(CHANGE);
    expect(view.units.find((u) => u.name === "form")?.amendment).toEqual(amendment);
    expect(view.units.find((u) => u.name === "api")?.amendment).toBeUndefined();
  });

  test("an add is about the change: no unit id", async () => {
    await planInBuild(h, "form");
    must(await ask({ ...edit, op: "add", unitName: "extra" }));
    expect(h.requests.amendments[0]).not.toHaveProperty("unitId");
    expect(h.requests.amendments[0]).toMatchObject({ op: "add", key: `amend:${CHANGE}:extra:1` });
  });

  test("the key counts earlier amendments of the same unit name", async () => {
    await planInBuild(h, "form");
    must(await ask(edit));
    const [first] = await h.repo().amendments(CHANGE);
    await h.repo().putAmendment({ ...first!, state: "rejected" });
    must(await ask(edit));
    expect(h.requests.amendments.map((a) => a.key)).toEqual([
      `amend:${CHANGE}:form:1`,
      `amend:${CHANGE}:form:2`,
    ]);
  });

  test("an invalid-request from the port is invalid-amendment and stores nothing", async () => {
    await planInBuild(h, "form");
    h.requests.refuseAmendments("no such unit");
    const before = h.unitsChanged().length;
    expect(await ask(edit)).toMatchObject({ ok: false, error: { code: "invalid-amendment" } });
    expect(await h.repo().amendments(CHANGE)).toEqual([]);
    expect(h.unitsChanged()).toHaveLength(before);
  });

  test("Dropping a dependency is refused and no request is opened", async () => {
    const raw = [
      rawUnit("api", { verify: "bun test api.test.ts" }),
      rawUnit("form", { verify: "bun test form.test.ts", depends: ["api"] }),
    ];
    must(await h.service.writePlan(CHANGE, raw, { actor: "agent" }));
    h.setPhase("build");
    await h.service.lock(CHANGE);
    expect(await ask({ op: "drop", unitName: "api", reason: "not needed" })).toMatchObject({
      ok: false,
      error: { code: "invalid-amendment" },
    });
    expect(h.requests.amendments).toEqual([]);
  });

  test("a malformed request lists every invalid field", async () => {
    await planInBuild(h, "form");
    const r = await ask({ op: "rename", unitName: 3, reason: "" });
    expect(r).toMatchObject({ ok: false, error: { code: "invalid-amendment" } });
    const issues = (r.ok ? [] : r.error.details?.["issues"]) as { path: string }[];
    const paths = issues.map((i) => i.path);
    expect(paths.toSorted()).toEqual(["op", "reason", "unitName"]);
    expect(h.requests.amendments).toEqual([]);
  });

  test("a second pending amendment of the same unit is refused", async () => {
    await planInBuild(h, "form");
    must(await ask(edit));
    expect(await ask(edit)).toMatchObject({ ok: false, error: { code: "invalid-amendment" } });
    expect(h.requests.amendments).toHaveLength(1);
  });

  test("in plan the plan is not locked: refused, nothing opened", async () => {
    must(await h.service.writePlan(CHANGE, [rawUnit("form")], { actor: "agent" }));
    expect(await ask(edit)).toMatchObject({ ok: false, error: { code: "plan-not-locked" } });
    expect(h.requests.amendments).toEqual([]);
  });

  test("a refusal after the request opened warns once about the orphaned request", async () => {
    await planInBuild(h, "form");
    const open = h.requests.openAmendment.bind(h.requests);
    h.requests.openAmendment = async (req) => {
      const opened = await open(req);
      // Another pending amendment of the unit lands before the decision: the decide refuses.
      const other = {
        ...edit,
        id: "other",
        changeId: CHANGE,
        requestId: opened.ok ? opened.value : "x",
      };
      await h.repo().putAmendment({ ...other, state: "pending" } as never);
      return opened;
    };
    expect(await ask(edit)).toMatchObject({ ok: false, error: { code: "invalid-amendment" } });
    const warns = h.logger.logs.filter((l) => l.fields?.["code"] === "amendment-request-orphaned");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.fields).toMatchObject({ changeId: CHANGE });
  });

  test("a missed phase-entered event locks the plan first", async () => {
    must(await h.service.writePlan(CHANGE, [rawUnit("form")], { actor: "agent" }));
    h.setPhase("build");
    must(await ask(edit));
    expect((await h.repo().plan(CHANGE))?.lock).toBeDefined();
  });

  test("runs in a span units.requestAmendment with the change id; a refusal sets error.code", async () => {
    await planInBuild(h, "form");
    await ask({ op: "drop", unitName: "nope", reason: "r" });
    expect(h.tracer.spans.find((s) => s.name === "units.requestAmendment")).toMatchObject({
      attributes: { "change.id": CHANGE, "error.code": "invalid-amendment" },
    });
  });
});
