import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { Work } from "@livespec/decider";
import { recordingLogger } from "../testing/index.ts";
import type { SessionRecord } from "../../src/store/index.ts";
import type { SessionPoolDeps } from "../../src/server/deps.ts";
import { sessionRiskSignals, withRisk } from "../../src/server/risk-signals.ts";

const CHANGE = idOf("change", "change-1");
const MIGRATION = "db/migrations/002_add.ts";

const record = (role: SessionRecord["role"], work: Work): SessionRecord => ({
  id: idOf("session", "s-1"),
  projectId: idOf("project", "p-1"),
  subject: { kind: "change", id: CHANGE },
  role,
  generation: null,
  taskId: "task-1",
  roleKey: "task-1",
  cwd: "/work",
  work,
  phaseKind: null,
  pack: null,
  unitId: null,
  attempt: 1,
  triedModels: [],
  pin: null,
  decisionId: null,
  priority: "normal",
  paused: false,
  agentId: null,
  model: null,
  effort: null,
  agentSessionId: null,
  state: "pending",
  warmUntil: null,
  activityVersion: 0,
  createdAt: new Date(0),
  endedAt: null,
  endReason: null,
  holdAfter: null,
});

const main = record("main", { kind: "main", phase: "build", areas: [], ui: false });

function core(riskFiles: SessionPoolDeps["riskFiles"]) {
  const logger = recordingLogger();
  const calls: unknown[] = [];
  const deps = {
    riskFiles: async (s: Parameters<SessionPoolDeps["riskFiles"]>[0]) => {
      calls.push(s);
      return riskFiles(s);
    },
    logger,
  };
  return { core: { deps }, logger, calls };
}

describe("sessionRiskSignals", () => {
  test("Implementer signals from its files", async () => {
    const c = core(async () => []);
    const r = record("implementer", {
      kind: "implementer",
      difficulty: "low",
      tags: [],
      files: ["db/migrations/004.sql"],
      fixRound: 0,
    });
    expect(await sessionRiskSignals(c.core, r)).toEqual(["migration"]);
    expect(c.calls).toHaveLength(0);
  });

  test("Main session reads the files of its units", async () => {
    expect(await sessionRiskSignals(core(async () => [MIGRATION]).core, main)).toEqual([
      "migration",
    ]);
    expect(await sessionRiskSignals(core(async () => ["src/a.ts"]).core, main)).toEqual([]);
  });

  test("Failed unit read does not block", async () => {
    const c = core(async () => {
      throw new Error("db down");
    });
    expect(await sessionRiskSignals(c.core, main)).toEqual([]);
    const warns = c.logger.logs.filter((l) => l.level === "warn");
    expect(warns).toHaveLength(1);
    expect(JSON.stringify(warns[0]?.fields)).toContain("s-1");
  });

  test("Other roles have none and do not read", async () => {
    const c = core(async () => [MIGRATION]);
    const shaping = record("shaping", { kind: "shaping" });
    for (const r of [
      shaping,
      record("scout", { kind: "scout" }),
      record("reviewer", { kind: "reviewer" }),
    ]) {
      expect(await sessionRiskSignals(c.core, r)).toEqual([]);
    }
    expect(c.calls).toHaveLength(0);
  });
});

describe("withRisk", () => {
  test("No signal keeps the same work, even when risky", () => {
    const work: Work = { kind: "scout", risky: true };
    expect(withRisk(work, [])).toBe(work);
  });

  test("A signal marks the work risky", () => {
    expect(withRisk({ kind: "scout" }, ["migration"]).risky).toBe(true);
  });
});
