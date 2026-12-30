import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { createChangesService } from "../../src/server/changes-service.ts";
import { checkAuthoringInUnit } from "../../src/server/in-unit.ts";
import { FakeChangeUnits, FakeGateStatus } from "../fakes/ports.ts";
import {
  codeOf,
  create,
  moveTo,
  must,
  setupChanges,
  started,
  type Harness,
} from "./test-support.ts";

let current: Harness | undefined;
const setup = async () => (current = await setupChanges());
afterEach(() => current?.dispose());

const writtenRows = async (h: Harness, id: ChangeId) =>
  (await h.service.timeline(id)).filter((s) => s.kind === "document-written");

const write = (
  h: Harness,
  id: ChangeId,
  fields: Parameters<Harness["service"]["writeDocument"]>[1],
) => h.service.writeDocument(id, fields, "agent");

describe("Change document", () => {
  test("Written fields only", async () => {
    const h = await setup();
    const change = await started(h, "x");
    must(await write(h, change.id, { problem: "Burst traffic" }));
    const published = h.bus.published.length;
    h.clock.advance(1000);
    const written = must(await write(h, change.id, { scope: "Per-IP cap" }));
    const stored = {
      changeId: change.id,
      problem: "Burst traffic",
      scope: "Per-IP cap",
      version: 2,
      updatedAt: h.clock.now(),
    };
    expect(written).toEqual(stored);
    expect(await h.service.document(change.id)).toEqual(stored);
    expect((await writtenRows(h, change.id)).map((s) => s.detail)).toEqual(["problem", "scope"]);
    expect(h.bus.published.slice(published)).toMatchObject([
      { type: "change.step-recorded", payload: { changeId: change.id, step: "document-written" } },
    ]);
  });

  test("A field given as undefined keeps the stored one", async () => {
    const h = await setup();
    const change = await started(h, "x");
    must(await write(h, change.id, { problem: "Burst traffic" }));
    const fields = { scope: "Per-IP cap" };
    Reflect.set(fields, "problem", undefined);
    const written = must(await write(h, change.id, fields));
    expect(written).toMatchObject({ problem: "Burst traffic", scope: "Per-IP cap" });
  });

  test("A write leaves the version of the change", async () => {
    const h = await setup();
    const change = await started(h, "x");
    must(await write(h, change.id, { problem: "Burst traffic", design: "A window" }));
    expect(must(await h.service.get(change.id))).toEqual(change);
    expect((await writtenRows(h, change.id)).map((s) => s.detail)).toEqual(["problem,design"]);
  });

  test("Same content again", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const first = must(await write(h, change.id, { problem: "Burst traffic" }));
    const published = h.bus.published.length;
    h.clock.advance(1000);
    expect(must(await write(h, change.id, { problem: "Burst traffic" }))).toEqual(first);
    expect(await writtenRows(h, change.id)).toHaveLength(1);
    expect(h.bus.published).toHaveLength(published);
  });

  test("Blank field", async () => {
    const h = await setup();
    const change = await started(h, "x");
    expect(codeOf(await write(h, change.id, { scope: "  " }))).toBe("invalid-document");
    expect(codeOf(await write(h, change.id, {}))).toBe("invalid-document");
    expect(await h.service.document(change.id)).toBeUndefined();
    expect(await writtenRows(h, change.id)).toEqual([]);
  });

  test("The document survives the close of its change", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const written = must(await write(h, change.id, { problem: "Burst traffic" }));
    must(await h.service.abandon(change.id, "user"));
    expect(await h.service.document(change.id)).toEqual(written);
    expect(codeOf(await write(h, change.id, { problem: "Other" }))).toBe("change-closed");
  });

  test("An unknown change has no document to write", async () => {
    const h = await setup();
    const unknown = idOf("change", "nope");
    expect(codeOf(await write(h, unknown, { problem: "p" }))).toBe("change-not-found");
  });
});

describe("Authoring a spec", () => {
  test("Outside a specify phase", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "plan");
    expect(codeOf(await write(h, change.id, { problem: "p" }))).toBe("not-in-specify-phase");
    expect(await h.service.document(change.id)).toBeUndefined();
  });

  test("After the approval", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const approved = must(await write(h, change.id, { problem: "Burst traffic" }));
    const bound = new FakeGateStatus();
    bound.approve(change.id, "define", 1);
    const units = new FakeChangeUnits(h.store.db, h.deps.clock, { ...h, gates: bound });
    const service = createChangesService({ ...h.deps, units });
    const refused = await service.writeDocument(change.id, { problem: "Other" }, "agent");
    expect(codeOf(refused)).toBe("gate-approved");
    expect(await h.service.document(change.id)).toEqual(approved);
  });

  test("Approval of an earlier iteration", async () => {
    const h = await setup();
    const change = await started(h, "x");
    await moveTo(h, change.id, "plan");
    h.gates.approve(change.id, "define", 1);
    must(await h.service.returnToPhase(change.id, { phaseId: "define", reason: "r" }, "agent"));
    expect(must(await write(h, change.id, { problem: "p" })).version).toBe(1);
  });

  test("Check inside a caller's unit", async () => {
    const h = await setup();
    const change = await started(h, "x");
    const draft = await create(h, "draft");
    const check = async (id: ChangeId) =>
      (
        await transact(h.store.db, h.deps.clock, (unit) =>
          checkAuthoringInUnit(h.deps, unit, h.gates, id),
        )
      ).value;
    expect(must(await check(change.id)).id).toBe(change.id);
    expect(codeOf(await check(draft.id))).toBe("not-started");
    must(await h.service.abandon(change.id, "user"));
    expect(codeOf(await check(change.id))).toBe("change-closed");
    expect(codeOf(await check(idOf("change", "nope")))).toBe("change-not-found");
  });
});
