import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idOf } from "@livespec/contracts";
import {
  migrateToLatest,
  openStore,
  storeMigrations,
  type ModuleMigrations,
} from "@livespec/store";
import type { Kysely } from "kysely";
import { issuesByChange } from "../../src/domain/change-issues.ts";
import type { Brief, Shaping } from "../../src/domain/shaping.ts";
import { shapingOf } from "../testing/repository-contract.ts";
import {
  shapingsMigrations,
  sqliteShapingRepositories,
  type ShapingsDb,
} from "../../src/store/index.ts";

const CHANGE_ISSUES = "202612310000_shapings_change_issues";
const rateLimit = idOf("change", "c-rate");
const addLogin = idOf("change", "c-login");

const entry = (base: string, covers: number[]): Brief["changes"][number] => ({
  base,
  intent: "i",
  scope: "s",
  outOfScope: "o",
  affected: [],
  constraints: [],
  openQuestions: [],
  priority: "high",
  dependsOn: [],
  tags: [],
  covers,
});

const approved = (outcome: {
  created: { id: typeof rateLimit; name: string; index: number }[];
  amended: { id: typeof rateLimit; name: string }[];
}): Shaping["state"] => ({
  stage: "approved",
  activatedAt: new Date(2000),
  closedAt: new Date(3000),
  outcome,
});

const A = shapingOf("a", {
  openedAt: new Date(10),
  brief: {
    decisions: [],
    changes: [entry("rate-limit", [12, 9]), entry("extra", [30])],
    amendments: [],
  },
  state: approved({ created: [{ id: rateLimit, name: "rate-limit", index: 0 }], amended: [] }),
});
const B = shapingOf("b", {
  openedAt: new Date(20),
  brief: {
    decisions: [],
    changes: [],
    amendments: [
      { changeId: rateLimit, note: "n", covers: [14] },
      { changeId: addLogin, note: "n", covers: [] },
    ],
  },
  state: approved({
    created: [],
    amended: [
      { id: rateLimit, name: "rate-limit" },
      { id: addLogin, name: "add-login" },
    ],
  }),
});
const C = shapingOf("c", {
  openedAt: new Date(30),
  brief: { decisions: [], changes: [entry("declined", [40])], amendments: [] },
  state: { stage: "declined", closedAt: new Date(3000), reason: "no" },
});

// Outcome names entry 5 but the brief has one entry: skipped.
const D = shapingOf("d", {
  openedAt: new Date(40),
  brief: { decisions: [], changes: [entry("only", [50])], amendments: [] },
  state: approved({ created: [{ id: addLogin, name: "add-login", index: 5 }], amended: [] }),
});

const before: ModuleMigrations = {
  module: "shapings",
  migrations: Object.fromEntries(
    Object.entries(shapingsMigrations.migrations).filter(([name]) => name < CHANGE_ISSUES),
  ),
};

describe("Shapings persistence", () => {
  let dir: string | undefined;
  let db: Kysely<ShapingsDb> | undefined;
  afterEach(async () => {
    await db?.destroy();
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  });

  test("Shapings persistence / Existing approvals are backfilled", async () => {
    dir = await mkdtemp(join(tmpdir(), "shapings-migration-"));
    db = openStore<ShapingsDb>(join(dir, "store.sqlite"));
    await migrateToLatest(db, [storeMigrations, before]);
    const repo = sqliteShapingRepositories(db);
    for (const s of [A, B, C, D]) await repo.insert(s, []);
    await migrateToLatest(db, [storeMigrations, shapingsMigrations]);
    const issues = await sqliteShapingRepositories(db).changeIssues(shapingOf("x").projectId);
    expect(issues).toEqual(new Map([[rateLimit, [9, 12, 14]]]));
    const expected = issuesByChange(
      [A, B].flatMap((s) =>
        s.brief !== undefined && s.state.stage === "approved"
          ? [{ brief: s.brief, outcome: s.state.outcome }]
          : [],
      ),
    );
    expect(issues).toEqual(expected);
  });
});
