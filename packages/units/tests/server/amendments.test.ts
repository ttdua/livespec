import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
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
        planVersion: before + 1,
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
    const version = (await h.repo().plan(CHANGE))?.version;
    expect(await ask(edit)).toMatchObject({
      ok: false,
      error: { code: "invalid-amendment", message: "no such unit" },
    });
    expect(await h.repo().amendments(CHANGE)).toEqual([]);
    expect((await h.repo().plan(CHANGE))?.version).toBe(version);
    expect(h.unitsChanged()).toHaveLength(before);
  });

  test("Failed amendment request stores nothing", async () => {
    await planInBuild(h, "form");
    const version = (await h.repo().plan(CHANGE))?.version;
    h.requests.openAmendment = async () => {
      throw new Error("down");
    };
    await expect(ask(edit)).rejects.toThrow("down");
    expect(await h.repo().amendments(CHANGE)).toEqual([]);
    expect((await h.repo().plan(CHANGE))?.version).toBe(version);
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

  /** Runs `write` once, while the command gathers its spec facts. */
  function duringGather(write: () => Promise<unknown>) {
    const of = h.spec.of.bind(h.spec);
    let written = false;
    h.spec.of = async (changeId) => {
      if (!written) {
        written = true;
        await write();
      }
      return of(changeId);
    };
  }

  test("Refused on the reloaded plan", async () => {
    await planInBuild(h, "form");
    duringGather(() =>
      h.repo().putAmendment({
        id: "other",
        changeId: CHANGE,
        unitName: "form",
        op: "drop",
        reason: "r",
        requestId: idOf("request", "other"),
        state: "pending",
      }),
    );
    expect(await ask(edit)).toMatchObject({ ok: false, error: { code: "invalid-amendment" } });
    expect(h.requests.amendments).toEqual([]);
  });

  test("A lost plan version opens one request", async () => {
    await planInBuild(h, "form");
    duringGather(async () => {
      const plan = (await h.repo().plan(CHANGE))!;
      await h.repo().savePlan({ ...plan, version: plan.version + 1 }, plan.version);
    });
    const open = h.requests.openAmendment.bind(h.requests);
    let opens = 0;
    h.requests.openAmendment = (req) => {
      opens += 1;
      return open(req);
    };
    must(await ask(edit));
    expect(opens).toBe(1);
    expect(await h.repo().amendments(CHANGE)).toHaveLength(1);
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
