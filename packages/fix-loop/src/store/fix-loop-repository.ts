import { sql, type Kysely } from "kysely";
import type { FixLoopRepository } from "../server/ports.ts";
import {
  attemptToRow,
  buildToRow,
  reviewToRow,
  rowToAttempt,
  rowToBuild,
  rowToReview,
} from "./rows.ts";
import type { FixLoopTables } from "./schema.ts";

type BuildMethods = Pick<
  FixLoopRepository,
  "build" | "buildByTask" | "buildsOfChange" | "unsettledBuilds" | "putBuild"
>;
type AttemptMethods = Pick<FixLoopRepository, "attemptsOfUnit" | "attemptsOfChange" | "putAttempt">;
type ReviewMethods = Omit<FixLoopRepository, keyof BuildMethods | keyof AttemptMethods>;

function buildMethods(db: Kysely<FixLoopTables>): BuildMethods {
  const builds = () => db.selectFrom("fixloop_build").selectAll();
  return {
    async build(unitId) {
      const row = await builds().where("unit_id", "=", unitId).executeTakeFirst();
      return row && rowToBuild(row);
    },
    async buildByTask(taskId) {
      const row = await builds()
        .where("unit_id", "in", (q) =>
          q.selectFrom("fixloop_attempt").select("unit_id").where("task_id", "=", taskId),
        )
        .executeTakeFirst();
      return row && rowToBuild(row);
    },
    async buildsOfChange(changeId) {
      const rows = await builds().where("change_id", "=", changeId).orderBy("unit_id").execute();
      return rows.map(rowToBuild);
    },
    async unsettledBuilds() {
      const rows = await builds().where("settled", "=", 0).orderBy("unit_id").execute();
      return rows.map(rowToBuild);
    },
    async putBuild(build) {
      const row = buildToRow(build);
      await db
        .insertInto("fixloop_build")
        .values(row)
        .onConflict((oc) => oc.column("unit_id").doUpdateSet(row))
        .execute();
    },
  };
}

function attemptMethods(db: Kysely<FixLoopTables>): AttemptMethods {
  const attempts = () => db.selectFrom("fixloop_attempt").selectAll();
  const ordered = async (query: ReturnType<typeof attempts>) => {
    const rows = await query
      .orderBy("unit_id")
      .orderBy("budget_from")
      .orderBy("round")
      .orderBy("opened_at")
      .orderBy(sql`rowid`)
      .execute();
    return rows.map(rowToAttempt);
  };
  return {
    attemptsOfUnit: (unitId) => ordered(attempts().where("unit_id", "=", unitId)),
    attemptsOfChange: (changeId) => ordered(attempts().where("change_id", "=", changeId)),
    async putAttempt(attempt) {
      const row = attemptToRow(attempt);
      const { report, ...unreported } = row;
      await db
        .insertInto("fixloop_attempt")
        .values(row)
        .onConflict((oc) =>
          oc
            .columns(["unit_id", "budget_from", "round", "session_id"])
            .doUpdateSet(report === null ? unreported : row),
        )
        .execute();
    },
  };
}

function reviewMethods(db: Kysely<FixLoopTables>): ReviewMethods {
  const reviews = () => db.selectFrom("fixloop_review").selectAll();
  const one = async (query: ReturnType<typeof reviews>) => {
    const row = await query.executeTakeFirst();
    return row && rowToReview(row);
  };
  const inOpeningOrder = async (query: ReturnType<typeof reviews>) => {
    const rows = await query
      .orderBy("opened_at")
      .orderBy(sql`rowid`)
      .execute();
    return rows.map(rowToReview);
  };
  return {
    review: (sessionId) => one(reviews().where("session_id", "=", sessionId)),
    reviewByTask: (taskId) => one(reviews().where("task_id", "=", taskId)),
    reviewByRound: (roundId) => one(reviews().where("round_id", "=", roundId)),
    reviewsOfChange: (changeId) => inOpeningOrder(reviews().where("change_id", "=", changeId)),
    activeReviews: () =>
      inOpeningOrder(reviews().where("state_kind", "in", ["opening", "running"])),
    async putReview(dispatch) {
      const row = reviewToRow(dispatch);
      await db
        .insertInto("fixloop_review")
        .values(row)
        .onConflict((oc) => oc.column("session_id").doUpdateSet(row))
        .execute();
    },
  };
}

/** Puts replace by key; an attempt put without a report keeps the stored one. */
export function sqliteFixLoopRepository(db: Kysely<FixLoopTables>): FixLoopRepository {
  return { ...buildMethods(db), ...attemptMethods(db), ...reviewMethods(db) };
}
