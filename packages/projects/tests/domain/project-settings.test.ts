import { idOf } from "@livespec/contracts";
import { describe, expect, test } from "bun:test";
import { createProject } from "../../src/domain/project.ts";
import { changeProjectSettings } from "../../src/domain/project-settings.ts";

const base = createProject(
  {
    repo: { forge: "github", host: "h", owner: "o", name: "n" },
    integrationBranch: "main",
    connection: "c",
    orchestratorModel: { agentId: idOf("agent", "a"), modelId: "m" },
  },
  "/r",
  idOf("project", "p"),
  { now: new Date(1), eventId: idOf("event", "e0") },
).project;
const ctx = { now: new Date(5), eventId: idOf("event", "e1") };

describe("changeProjectSettings", () => {
  test("changed value bumps version and emits an event", () => {
    const r = changeProjectSettings(base, 1, { mode: "premium" }, ctx);
    if (!r.ok || r.value.change.kind !== "changed") throw new Error("expected change");
    expect(r.value.change.next.version).toBe(2);
    expect(r.value.change.next.value.mode).toBe("premium");
    expect(r.value.change.history).toEqual({
      version: 2,
      settings: r.value.change.next.value,
      changed: ["mode"],
      changedAt: ctx.now,
    });
    expect(r.value.event).toEqual({
      id: ctx.eventId,
      type: "project.settings-changed",
      occurredAt: ctx.now,
      projectId: base.id,
      payload: { version: 2, changed: ["mode"] },
    });
  });
  test("new projects default allowTierDown to false", () => {
    expect(base.settings.value.allowTierDown).toBe(false);
  });
  test("Defaults match the workflow settings table: no writable folders", () => {
    expect(base.settings.value.writableFolders).toEqual([]);
  });
  test("Folders are saved: the event names writableFolders", () => {
    const writableFolders = ["node_modules/.cache", "apps/web/gen"];
    const r = changeProjectSettings(base, 1, { writableFolders }, ctx);
    if (!r.ok || r.value.change.kind !== "changed") throw new Error("expected change");
    expect(r.value.change.next.value.writableFolders).toEqual(writableFolders);
    expect(r.value.event?.payload).toEqual({ version: 2, changed: ["writableFolders"] });
  });
  test("allowTierDown change is recorded as a changed path", () => {
    const r = changeProjectSettings(base, 1, { allowTierDown: true }, ctx);
    if (!r.ok || r.value.change.kind !== "changed") throw new Error("expected change");
    expect(r.value.change.next.value.allowTierDown).toBe(true);
    expect(r.value.event?.payload).toEqual({ version: 2, changed: ["allowTierDown"] });
  });
  test("equal values and empty patch are unchanged", () => {
    for (const patch of [{ mode: "standard" as const }, {}]) {
      const r = changeProjectSettings(base, 1, patch, ctx);
      expect(r).toEqual({ ok: true, value: { change: { kind: "unchanged" } } });
    }
  });
  test("stale version conflicts even with equal values", () => {
    const r = changeProjectSettings(base, 0, { mode: "standard" }, ctx);
    expect(!r.ok && r.error.code).toBe("settings-conflict");
  });
});
