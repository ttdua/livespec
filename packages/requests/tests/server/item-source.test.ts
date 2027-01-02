import { afterEach, expect, test } from "bun:test";
import { idOf, type DomainEvent } from "@livespec/contracts";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import {
  createReferencesProjector,
  referencesMigrations,
  type ReferencesTables,
} from "@livespec/references/server";
import { attachProjectors, transact, type OutboxTables, type UnitOfWork } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import type { Kysely } from "kysely";
import { decideAnswer } from "../../src/domain/answer.ts";
import {
  requestsMigrations,
  sqliteRequestRepositories,
  type RequestsTables,
} from "../../src/store/index.ts";
import {
  FakeAnswerUnits,
  FakeAskerSessions,
  FakeDefineGateConditions,
  FakeEvidenceResolver,
  FakeMainSessionOf,
  FakePlanApprovals,
  FakeReviewFindings,
  FakeReviewedShapings,
  RecordingAnswerDrafts,
  RecordingRequestInputs,
} from "../fakes/ports.ts";
import { requestItemSource } from "../../src/server/item-source.ts";
import { createRequestsService } from "../../src/server/requests-service.ts";
import { createUserAnswers } from "../../src/user/answers.ts";
import { must, present, question, recordingLogger, recordingTracer } from "./test-support.ts";

type DB = OutboxTables & RequestsTables & ReferencesTables;

let store: TestStore<DB> | undefined;
afterEach(() => store?.dispose());

async function setupIndexed() {
  store = await createTestStore<DB>({ modules: [referencesMigrations, requestsMigrations] });
  const { db } = store;
  attachProjectors(db, [createReferencesProjector<DB>([requestItemSource], (x) => x)]);
  const clock = new ManualClock(new Date("2026-12-21T10:00:00Z"));
  const checks = {
    evidence: new FakeEvidenceResolver(),
    findings: new FakeReviewFindings(),
    conditions: new FakeDefineGateConditions(),
    plans: new FakePlanApprovals(),
  };
  const deps = {
    db,
    repos: sqliteRequestRepositories,
    evidence: checks.evidence,
    findings: checks.findings,
    answerUnits: new FakeAnswerUnits(db, clock, checks),
    inputs: new RecordingRequestInputs(),
    askers: new FakeAskerSessions(),
    mainSessions: new FakeMainSessionOf(),
    drafts: new RecordingAnswerDrafts(),
    reviewedShapings: new FakeReviewedShapings(db, clock),
    clock,
    ids: new SequentialIdGenerator(),
    bus: new InMemoryEventBus(),
    logger: recordingLogger(),
    tracer: recordingTracer(),
  };
  const opened = must(await createRequestsService(deps).open(question()));
  const items = () => db.selectFrom("reference_items").selectAll().execute();
  return { db, clock, deps, opened, items };
}

test("an opened then answered question is indexed closed with its latest version", async () => {
  const { db, clock, opened, items } = await setupIndexed();
  expect((await items()).map((i) => [i.item_id, i.version, i.open])).toEqual([[opened.id, 1, 1]]);

  await transact(db, clock, async (uow: UnitOfWork<DB, DomainEvent>) => {
    // Kysely's conditional types do not narrow a transaction to fewer tables.
    const trx = uow.trx as unknown as Kysely<OutboxTables & RequestsTables>;
    const repo = sqliteRequestRepositories(trx);
    const r = present(await repo.get(opened.id), "opened request");
    const outcome = must(
      decideAnswer(
        r,
        { optionId: "a", contentVersion: "v" },
        { contentVersion: "v", findings: undefined, conditions: undefined },
        { now: clock.now(), eventId: () => idOf("event", "answer") },
      ),
    );
    await repo.save(outcome.request, r.version);
    for (const e of outcome.events) uow.recordEvent(e);
  });

  const [item] = await items();
  expect(item).toMatchObject({
    project_id: opened.projectId,
    kind: "request",
    item_id: opened.id,
    version: 2,
    title: "Which address?",
    text: "Blocks the build\nSocket\nPort",
    state: "answered",
    open: 0,
  });
});

test("Message leaves the index alone", async () => {
  const { deps, opened, items } = await setupIndexed();
  const before = await items();
  must(await createUserAnswers(deps).discuss(opened.id, "why?"));
  expect(await items()).toEqual(before);
  expect(requestItemSource.eventTypes).not.toContain("request.message-posted");
});

test("handles the five request events", () => {
  expect(requestItemSource.name).toBe("requests");
  expect([...requestItemSource.eventTypes].toSorted()).toEqual([
    "request.answered",
    "request.changes-requested",
    "request.opened",
    "request.revised",
    "request.withdrawn",
  ]);
});
