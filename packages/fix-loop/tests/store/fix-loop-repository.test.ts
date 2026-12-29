import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { migrateToLatest, storeMigrations } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { NEW_COUNTERS, type BuildState } from "../../src/domain/build.ts";
import type { ReviewDispatch } from "../../src/domain/review-dispatch.ts";
import type { FixLoopDb } from "../../src/server/deps.ts";
import type { FixLoopRepository } from "../../src/server/ports.ts";
import { fixLoopMigrations, sqliteFixLoopRepository } from "../../src/store/index.ts";
import {
  AT,
  CHANGE,
  FINDING,
  ROUND,
  SESSION,
  UNIT,
  attemptOf,
  buildOf,
  reviewOf,
} from "../testing/builders.ts";

const OTHER = idOf("unit", "u-2");
const NEXT = idOf("session", "s-2");
const counters = { replaced: 1, sentBack: 2, reminded: true, asked: true };

async function withRepo(
  run: (repo: FixLoopRepository, store: Awaited<ReturnType<typeof setup>>) => Promise<void>,
) {
  const store = await setup();
  try {
    await run(sqliteFixLoopRepository(store.db), store);
  } finally {
    await store.dispose();
  }
}
const setup = () => createTestStore<FixLoopDb>({ modules: [fixLoopMigrations] });

const states: BuildState[] = [
  { kind: "starting", round: 1, counters: NEW_COUNTERS },
  { kind: "starting", round: 2, counters, stop: "interrupted" },
  {
    kind: "building",
    round: 2,
    counters,
    sessionId: SESSION,
    taskId: "unit:u-1:s-1",
    reported: true,
    stop: "no-model",
  },
  { kind: "finishing", round: 3, counters, startSeq: 4 },
  {
    kind: "finishing",
    round: 3,
    counters,
    sessionId: SESSION,
    taskId: "unit:u-1:s-1",
    startSeq: 4,
    stop: "phase-left",
  },
  { kind: "ended", round: 3, outcome: "green", at: AT },
  { kind: "halted", round: 1, reason: "green-at-start", at: AT },
];

const reviews: ReviewDispatch[] = [
  reviewOf(),
  reviewOf({
    work: {
      kind: "reviewer",
      roundId: ROUND,
      subject: { kind: "unit", unitId: UNIT },
      persona: "security",
    },
    state: { kind: "running", reminded: true },
    blocked: "no-sandbox",
  }),
  reviewOf({
    taskId: "verify:s-1",
    work: { kind: "verifier", findingIds: [FINDING] },
    state: { kind: "ended", at: AT },
  }),
  reviewOf({
    taskId: "verify:s-2",
    work: { kind: "verifier", findingIds: [FINDING], headSha: "abc1" },
  }),
  reviewOf({ state: { kind: "cancelled", reason: "no-model", at: AT } }),
];

describe("fix loop store", () => {
  test("Migrations create the tables", () =>
    withRepo(async (_repo, store) => {
      const names = async (type: string) =>
        (
          await sql<{ name: string }>`
            select name from sqlite_master where type = ${type} and name like 'fixloop_%'
          `.execute(store.db)
        ).rows
          .map((r) => r.name)
          .toSorted();
      expect(await names("table")).toEqual(["fixloop_attempt", "fixloop_build", "fixloop_review"]);
      expect(await names("index")).toEqual([
        "fixloop_attempt_change",
        "fixloop_attempt_task",
        "fixloop_build_change",
        "fixloop_build_settled",
        "fixloop_review_change",
        "fixloop_review_state",
      ]);
      const recorded = await sql<{ name: string }>`select name from kysely_migration`.execute(
        store.db,
      );
      expect(recorded.rows.map((r) => r.name)).toContain("202701040001_fixloop_create_tables");
    }));

  test("stored review dispatches keep their round without the round column", async () => {
    const created = "202701040001_fixloop_create_tables";
    const before = {
      ...fixLoopMigrations,
      migrations: Object.fromEntries(
        Object.entries(fixLoopMigrations.migrations).filter(([name]) => name <= created),
      ),
    };
    const store = await createTestStore<FixLoopDb>({ modules: [before] });
    try {
      for (const [id, round] of [
        ["s-1", ROUND],
        ["s-2", null],
      ] as const) {
        const work = {
          kind: "reviewer",
          ...(round ? { roundId: round } : {}),
          subject: { kind: "change" },
        };
        await sql`
          insert into fixloop_review
            (session_id, task_id, change_id, project_id, phase_id, iteration, opened_at, work,
              round_id, state_kind, state)
          values (${id}, ${`review:${id}`}, ${CHANGE}, 'p-1', 'review', 1, 0, ${JSON.stringify(work)},
            ${round}, 'opening', '{"kind":"opening"}')
        `.execute(store.db);
      }
      await migrateToLatest(store.db, [storeMigrations, fixLoopMigrations]);
      const columns = await sql<{ name: string }>`pragma table_info(fixloop_review)`.execute(
        store.db,
      );
      expect(columns.rows.map((c) => c.name)).not.toContain("round_id");
      const kept = await sqliteFixLoopRepository(store.db).activeReviews();
      const subject = { kind: "change" } as const;
      expect(kept.map((d) => [d.sessionId, d.work])).toEqual([
        [SESSION, { kind: "reviewer", roundId: ROUND, subject }],
        [NEXT, { kind: "reviewer", subject }],
      ]);
    } finally {
      await store.dispose();
    }
  });

  test.each(states)("a build round-trips in state %o", (state) =>
    withRepo(async (repo) => {
      const build = buildOf({
        state,
        run: 3,
        budgetFrom: 2,
        release: { taskId: "unit:u-1:s-1", how: "rest" },
        settled: true,
      });
      await repo.putBuild(buildOf());
      await repo.putBuild(build);
      expect(await repo.build(UNIT)).toEqual(build);
      expect(await repo.buildsOfChange(CHANGE)).toEqual([build]);
    }),
  );

  test("a build is found by any task of its unit", () =>
    withRepo(async (repo) => {
      await repo.putBuild(buildOf());
      await repo.putAttempt(attemptOf());
      expect(await repo.buildByTask(attemptOf().taskId)).toEqual(buildOf());
      expect(await repo.buildByTask("unit:u-1:other")).toBeUndefined();
      expect(await repo.build(OTHER)).toBeUndefined();
    }));

  test("unsettled builds hold a resting green build and no settled one", () =>
    withRepo(async (repo) => {
      const resting = buildOf({ state: states[5]!, settled: false });
      await repo.putBuild(resting);
      await repo.putBuild(buildOf({ unitId: OTHER, state: states[5]!, settled: true }));
      expect(await repo.unsettledBuilds()).toEqual([resting]);
    }));

  test("an attempt written again without a report keeps its report", () =>
    withRepo(async (repo) => {
      const report = { notes: "n", discoveries: ["d"], testsRun: ["t"] };
      await repo.putAttempt(attemptOf({ report }));
      await repo.putAttempt(attemptOf());
      expect(await repo.attemptsOfUnit(UNIT)).toEqual([attemptOf({ report })]);
      const second = { ...report, notes: "second" };
      await repo.putAttempt(attemptOf({ report: second }));
      expect(await repo.attemptsOfUnit(UNIT)).toEqual([attemptOf({ report: second })]);
    }));

  test("attempts come by unit, budget, round and opening time", () =>
    withRepo(async (repo) => {
      const later = new Date(AT.getTime() + 1);
      const ordered = [
        attemptOf({ round: 4 }),
        attemptOf({ budgetFrom: 9, round: 1 }),
        attemptOf({ budgetFrom: 9, round: 2, sessionId: NEXT }),
        attemptOf({ budgetFrom: 9, round: 2, openedAt: later }),
        attemptOf({ unitId: OTHER }),
      ];
      for (const a of ordered.toReversed()) await repo.putAttempt(a);
      expect(await repo.attemptsOfChange(CHANGE)).toEqual(ordered);
      expect(await repo.attemptsOfUnit(OTHER)).toEqual([ordered[4]!]);
    }));

  test.each(reviews)("a review dispatch round-trips %o", (dispatch) =>
    withRepo(async (repo) => {
      await repo.putReview(reviewOf({ taskId: dispatch.taskId }));
      await repo.putReview(dispatch);
      expect(await repo.review(SESSION)).toEqual(dispatch);
      expect(await repo.reviewByTask(dispatch.taskId)).toEqual(dispatch);
      const active = dispatch.state.kind === "opening" || dispatch.state.kind === "running";
      expect(await repo.activeReviews()).toEqual(active ? [dispatch] : []);
    }),
  );

  test.each([
    ["fixloop_build", "state", "{", "fix loop build u-1"],
    ["fixloop_build", "release", '{"how":"x"}', "fix loop build u-1"],
    ["fixloop_attempt", "report", '{"notes":1}', "fix loop attempt u-1"],
    ["fixloop_review", "work", '{"kind":"x"}', "fix loop review s-1"],
    ["fixloop_review", "state", "null", "fix loop review s-1"],
  ])("a corrupt %s.%s names its owner", (table, column, value, owner) =>
    withRepo(async (repo, store) => {
      await repo.putBuild(buildOf());
      await repo.putAttempt(attemptOf());
      await repo.putReview(reviewOf());
      await sql`update ${sql.table(table)} set ${sql.ref(column)} = ${value}`.execute(store.db);
      const reads = {
        fixloop_build: () => repo.build(UNIT),
        fixloop_attempt: () => repo.attemptsOfUnit(UNIT),
        fixloop_review: () => repo.review(SESSION),
      };
      await expect(reads[table as keyof typeof reads]()).rejects.toThrow(owner);
    }),
  );
});
