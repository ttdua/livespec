import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { openStore, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { decideAbandon, decideRecord, decideSubmit } from "../../src/domain/decide.ts";
import { TASK, findingItem, surveyOf } from "../testing/builders.ts";
import {
  scoutsMigrations,
  sqliteSurveyRepository,
  type ScoutsTables,
} from "../../src/store/index.ts";

type Db = OutboxTables & ScoutsTables;
const NOW = new Date("2026-12-25T11:00:00Z");

const setup = () => createTestStore<Db>({ modules: [scoutsMigrations] });

describe("scouts store", () => {
  test("Migrations create the tables", async () => {
    const store = await setup();
    try {
      const tables = await sql<{ name: string }>`
        select name from sqlite_master where type = 'table' and name like 'scout_%'
      `.execute(store.db);
      expect(tables.rows.map((r) => r.name).toSorted()).toEqual(["scout_finding", "scout_survey"]);
      const recorded = await sql<{ name: string }>`select name from kysely_migration`.execute(
        store.db,
      );
      expect(recorded.rows.map((r) => r.name)).toContain("202612300000_scouts_create_tables");
    } finally {
      await store.dispose();
    }
  });

  test("insert then byTask and byId", async () => {
    const store = await setup();
    try {
      const repo = sqliteSurveyRepository(store.db);
      const survey = surveyOf();
      expect(await repo.insertIfAbsent(survey)).toBe(true);
      expect(await repo.byTask(TASK)).toEqual(survey);
      expect(await repo.byId(survey.id)).toEqual(survey);
      expect(await repo.byTask("other")).toBeUndefined();
    } finally {
      await store.dispose();
    }
  });

  test("a stored task id is not inserted twice", async () => {
    const store = await setup();
    try {
      const repo = sqliteSurveyRepository(store.db);
      await repo.insertIfAbsent(surveyOf());
      const again = surveyOf({ id: idOf("session", "s-10"), dispatcher: idOf("session", "s-2") });
      expect(await repo.insertIfAbsent(again)).toBe(false);
      expect((await repo.byTask(TASK))?.dispatcher).toBe(idOf("session", "s-1"));
      expect(await repo.byId(idOf("session", "s-10"))).toBeUndefined();
    } finally {
      await store.dispose();
    }
  });

  test("Findings survive a restart", async () => {
    const store = await setup();
    try {
      const repo = sqliteSurveyRepository(store.db);
      await repo.insertIfAbsent(surveyOf());
      const first = decideRecord(surveyOf(), [findingItem(), findingItem({ text: "second" })], NOW);
      if (!first.ok || first.value.survey === undefined) throw new Error("unexpected");
      await repo.appendFindings(first.value.survey.id, first.value.survey.findings);
      await repo.saveState(first.value.survey);
      const more = decideRecord(first.value.survey, [findingItem({ text: "third" })], NOW);
      if (!more.ok || more.value.survey === undefined) throw new Error("unexpected");
      await repo.appendFindings(more.value.survey.id, more.value.survey.findings.slice(2));
      await repo.saveState(more.value.survey);

      const second = openStore<Db>(store.path);
      const read = await sqliteSurveyRepository(second).byTask(TASK);
      await second.destroy();
      expect(read?.findings.map((f) => [f.seq, f.text])).toEqual([
        [0, "rateLimit has three callers"],
        [1, "second"],
        [2, "third"],
      ]);
      expect(read?.findings[0]).toEqual(first.value.survey.findings[0]);
      expect(read?.version).toBe(3);
    } finally {
      await store.dispose();
    }
  });

  test("states and results round-trip", async () => {
    const store = await setup();
    try {
      const repo = sqliteSurveyRepository(store.db);
      await repo.insertIfAbsent(surveyOf());
      const done = decideSubmit(surveyOf(), { summary: "s", openPoints: ["p"] }, NOW);
      if (!done.ok) throw new Error("unexpected");
      await repo.saveState(done.value);
      expect((await repo.byTask(TASK))?.state).toEqual(done.value.state);

      await repo.insertIfAbsent(surveyOf({ id: idOf("session", "s-2"), taskId: "t2" }));
      const gone = decideAbandon(surveyOf({ id: idOf("session", "s-2"), taskId: "t2" }), NOW);
      if (gone === undefined) throw new Error("unexpected");
      await repo.saveState(gone);
      expect((await repo.byId(gone.id))?.state).toEqual({ kind: "abandoned", closedAt: NOW });
    } finally {
      await store.dispose();
    }
  });

  test("Surveys of a Shaping", async () => {
    const store = await setup();
    try {
      const repo = sqliteSurveyRepository(store.db);
      const sh2 = { kind: "shaping", shapingId: idOf("shaping", "sh-2") } as const;
      const a = surveyOf({ id: idOf("session", "s-b"), taskId: "ta" });
      const b = {
        ...surveyOf({ id: idOf("session", "s-a"), taskId: "tb" }),
        openedAt: new Date(OPENED_LATER),
      };
      await repo.insertIfAbsent(b);
      await repo.insertIfAbsent(a);
      await repo.insertIfAbsent(
        surveyOf({ id: idOf("session", "s-c"), taskId: "tc", subject: sh2 }),
      );
      const listed = await repo.listBySubject(a.subject);
      expect(listed.map((s) => s.id)).toEqual([a.id, b.id]);
    } finally {
      await store.dispose();
    }
  });

  test("listOpen skips closed surveys", async () => {
    const store = await setup();
    try {
      const repo = sqliteSurveyRepository(store.db);
      const sh2 = { kind: "shaping", shapingId: idOf("shaping", "sh-2") } as const;
      const a = surveyOf({ id: idOf("session", "s-b"), taskId: "ta" });
      const b = {
        ...surveyOf({ id: idOf("session", "s-a"), taskId: "tb" }),
        openedAt: new Date(OPENED_LATER),
      };
      await repo.insertIfAbsent(b);
      await repo.insertIfAbsent(a);
      await repo.insertIfAbsent(
        surveyOf({ id: idOf("session", "s-c"), taskId: "tc", subject: sh2 }),
      );
      const gone = decideAbandon(a, NOW);
      if (gone === undefined) throw new Error("unexpected");
      await repo.saveState(gone);
      expect((await repo.listOpen()).map((s) => s.id).toSorted()).toEqual([
        idOf("session", "s-a"),
        idOf("session", "s-c"),
      ]);
    } finally {
      await store.dispose();
    }
  });

  test("a change subject round-trips", async () => {
    const store = await setup();
    try {
      const repo = sqliteSurveyRepository(store.db);
      const s = surveyOf({ subject: { kind: "change", changeId: idOf("change", "c-1") } });
      await repo.insertIfAbsent(s);
      expect((await repo.byTask(TASK))?.subject).toEqual(s.subject);
      expect(await repo.listBySubject(s.subject)).toHaveLength(1);
    } finally {
      await store.dispose();
    }
  });

  test("a corrupt row names the survey", async () => {
    const store = await setup();
    try {
      const repo = sqliteSurveyRepository(store.db);
      await repo.insertIfAbsent(surveyOf());
      await store.db.updateTable("scout_survey").set({ state: "bogus" }).execute();
      await expect(repo.byTask(TASK)).rejects.toThrow("corrupt scout survey s-9");
    } finally {
      await store.dispose();
    }
  });
});

const OPENED_LATER = "2026-12-25T10:30:00Z";
