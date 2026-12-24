import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import { idOf, type RequestId, type SessionId } from "@livespec/contracts";
import { ManualClock } from "@livespec/contracts/fakes";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { orchestratorMigrations } from "@livespec/orchestrator/server";
import { sqliteRequestRepositories } from "@livespec/requests";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import { transact } from "@livespec/store";
import { RESUME_ANSWERS_EFFECT, sqliteUnitRepositories } from "@livespec/units";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import { requestAnswersOf } from "../../../apps/web/src/lib/server/composition/unit-requests.ts";
import {
  ChangesToken,
  EffectDispatcherToken,
  InputQueueToken,
  RequestsToken,
  StoreToken,
  UnitsToken,
  UserAnswersToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  buildWorld,
  reopen,
  startAndCommit,
  type Planned,
  type World,
} from "./support/units-world.ts";

const formOf = async (w: World, { changeId }: Planned) =>
  (await w.app.resolve(UnitsToken).listUnits(changeId)).units[0];

/** `form` is stuck and its request was answered `continue` while `units` was not subscribed. */
async function missedContinue(options: Parameters<typeof buildWorld>[0]): Promise<Planned> {
  const planned = await buildWorld(options);
  await startAndCommit(planned);
  const finished = await planned.w.app.resolve(UnitsToken).finish(planned.unitId, {});
  if (!finished.ok) throw new Error(finished.error.code);
  const requestId = (await formOf(planned.w, planned))?.stuckRequestId;
  if (requestId === undefined) throw new Error("form is not stuck");
  const w = await reopen(planned.w, { units: false });
  const view = await w.app.resolve(RequestsToken).get(requestId);
  if (!view.ok) throw new Error(view.error.code);
  const answered = await w.app.resolve(UserAnswersToken).answer(requestId, {
    optionId: "continue",
    contentVersion: view.value.contentVersion,
  });
  if (!answered.ok) throw new Error(answered.error.code);
  return { ...planned, w };
}

async function mainSessionOfChange({ w, changeId }: Planned): Promise<SessionId> {
  const change = await w.app.resolve(ChangesToken).get(changeId);
  if (!change.ok || change.value.state.stage !== "started") throw new Error("not started");
  const { mainSession } = change.value.state;
  if (mainSession === undefined) throw new Error("no main session");
  return mainSession;
}

/** `FakeMainSessions` stores no session row, and the pool refuses an Input of an unknown one. */
async function storeIdleSession(planned: Planned, id: SessionId): Promise<void> {
  const { w, changeId } = planned;
  const sessions = sqliteSessionRepository(w.app.resolve(StoreToken));
  await sessions.insert({
    id,
    projectId: w.projectId,
    subject: { kind: "change", id: changeId },
    role: "main",
    generation: 1,
    taskId: `change:${changeId}`,
    cwd: "/w",
    work: { kind: "main", phase: "build", areas: [], ui: false },
    phaseKind: "build",
    pack: null,
    priority: "normal",
    paused: false,
    createdAt: new Date(0),
  });
  await sessions.setState(id, "idle");
}

describe("units answer recovery", () => {
  test("Stuck answer missed before a stop is applied at start", async () => {
    const planned = await missedContinue({ loops: { fix_rounds: 1 } });
    expect((await formOf(planned.w, planned))?.status).toBe("stuck");

    const w = await reopen(planned.w, { units: true });
    try {
      expect((await formOf(w, planned))?.status).not.toBe("stuck");
    } finally {
      await w.dispose();
    }
  }, 10_000); // timeout: wires the whole app and drives a change to build

  test("The composed dispatcher runs the units.resume effect", async () => {
    const planned = await missedContinue({ loops: { fix_rounds: 1 } });
    const { w } = planned;
    try {
      const store = w.app.resolve(StoreToken);
      await transact(store, new ManualClock(new Date(0)), (uow) =>
        uow.enqueueEffect({
          kind: RESUME_ANSWERS_EFFECT,
          idempotencyKey: "units-resume:test",
          payload: {},
        }),
      );
      expect((await formOf(w, planned))?.status).toBe("stuck");

      await w.app.resolve(EffectDispatcherToken).runDue();

      expect((await formOf(w, planned))?.status).not.toBe("stuck");
      const effects = await store
        .selectFrom("store_effects")
        .select(["state", "last_error"])
        .where("kind", "=", RESUME_ANSWERS_EFFECT)
        .execute();
      expect(effects).toEqual([{ state: "done", last_error: null }]);
    } finally {
      await w.dispose();
    }
  }, 10_000); // timeout: wires the whole app and drives a change to build

  test("Request outcomes are read from the store", async () => {
    const { w, changeId } = await buildWorld({ loops: { fix_rounds: 1 } });
    try {
      const amend = async (): Promise<RequestId> => {
        const asked = await w.app
          .resolve(UnitsToken)
          .requestAmendment(changeId, { op: "drop", unitName: "form", reason: "r" }, {});
        if (!asked.ok) throw new Error(asked.error.code);
        return asked.value.requestId;
      };
      const answers = requestAnswersOf(sqliteRequestRepositories(w.app.resolve(StoreToken)));
      const first = await amend();
      const unknown = idOf("request", "gone");
      expect(await answers.outcomes([first, unknown])).toEqual({ ended: new Map(), unread: [] });

      const view = await w.app.resolve(RequestsToken).get(first);
      if (!view.ok) throw new Error(view.error.code);
      const answered = await w.app.resolve(UserAnswersToken).answer(first, {
        optionId: "reject",
        contentVersion: view.value.contentVersion,
      });
      expect(answered.ok).toBe(true);
      const second = await amend();
      const abandoned = await w.app.resolve(ChangesToken).abandon(changeId, "user");
      expect(abandoned.ok).toBe(true);

      expect(await answers.outcomes([first, second, unknown])).toEqual({
        ended: new Map([
          [first, { kind: "answered", optionId: "reject" }],
          [second, { kind: "withdrawn" }],
        ]),
        unread: [],
      });
    } finally {
      await w.dispose();
    }
  }, 10_000); // timeout: wires the whole app and drives a change to build

  test("a request that cannot be read is reported beside the others", async () => {
    const broken = idOf("request", "broken");
    const error = new Error("corrupt row");
    const answers = requestAnswersOf({
      get: async (id) => {
        if (id === broken) throw error;
        return undefined;
      },
    });

    expect(await answers.outcomes([broken, idOf("request", "gone")])).toEqual({
      ended: new Map(),
      unread: [{ requestId: broken, error }],
    });
  });

  test("Unreadable request row at start", async () => {
    const planned = await buildWorld({ loops: { fix_rounds: 1 } });
    const { changeId, unitId } = planned;
    let w = planned.w;
    try {
      await startAndCommit(planned);
      const finished = await w.app.resolve(UnitsToken).finish(unitId, {});
      if (!finished.ok) throw new Error(finished.error.code);
      const stuck = await formOf(w, planned);
      if (stuck?.stuckRequestId === undefined) throw new Error("form is not stuck");
      const amendment = await w.app
        .resolve(UnitsToken)
        .requestAmendment(
          changeId,
          { op: "add", unitName: "extra", contract: stuck.contract, reason: "r" },
          {},
        );
      if (!amendment.ok) throw new Error(amendment.error.code);
      const { requestId } = amendment.value;

      w = await reopen(w, { units: false });
      for (const [id, optionId] of [
        [stuck.stuckRequestId, "continue"],
        [requestId, "reject"],
      ] as const) {
        const view = await w.app.resolve(RequestsToken).get(id);
        if (!view.ok) throw new Error(view.error.code);
        const answered = await w.app
          .resolve(UserAnswersToken)
          .answer(id, { optionId, contentVersion: view.value.contentVersion });
        expect(answered.ok).toBe(true);
      }
      const rowState = () =>
        w.app
          .resolve(StoreToken)
          .selectFrom("request")
          .select("state")
          .where("id", "=", requestId)
          .executeTakeFirstOrThrow();
      const writeRowState = (state: string) =>
        w.app
          .resolve(StoreToken)
          .updateTable("request")
          .set({ state })
          .where("id", "=", requestId)
          .execute();
      const amendmentState = async () => {
        const amendments = await sqliteUnitRepositories(w.app.resolve(StoreToken)).amendments(
          changeId,
        );
        return amendments.find((a) => a.requestId === requestId)?.state;
      };
      const { state: intact } = await rowState();
      await writeRowState('{"stage":"gone"}');

      w = await reopen(w, { units: true });
      w = await reopen(w, { units: true });

      expect((await formOf(w, planned))?.status).not.toBe("stuck");
      expect(await amendmentState()).toBe("pending");
      const resumes = await w.app
        .resolve(StoreToken)
        .selectFrom("store_effects")
        .select("state")
        .where("kind", "=", RESUME_ANSWERS_EFFECT)
        .execute();
      expect(resumes).toHaveLength(1);

      await writeRowState(intact);
      await w.app.resolve(EffectDispatcherToken).runDue();

      expect(await amendmentState()).toBe("rejected");
    } finally {
      await w.dispose();
    }
  });

  test("Budget restarts before the answer is replayed", async () => {
    const planned = await missedContinue({
      loops: { fix_rounds: 1 },
      modules: [orchestratorMigrations],
    });
    const { w } = planned;
    const dataDir = await mkdtemp(join(tmpdir(), "livespec-recovery-"));
    try {
      const session = await mainSessionOfChange(planned);
      await storeIdleSession(planned, session);
      await w.app.dispose();
      {
        using db = new Database(w.storePath);
        db.run(`create trigger input_before_restart before insert on inputs
          when exists (select 1 from unit where stuck_request_id is not null)
          begin select raise(abort, 'stuck'); end`);
      }
      const app = await composeApp(
        testAppConfig({
          dataDir,
          storage: { databasePath: w.storePath },
          notifications: { desktop: false },
        }),
        {
          home: "/home/u",
          env: {},
          input: { argv: [], env: {}, platform: "linux", home: "/home/u" },
          keychain: new InMemoryKeychain(),
          forge: () => fakeForgeAdapters(),
        },
      );
      try {
        const effects = await app
          .resolve(StoreToken)
          .selectFrom("store_effects")
          .select(["state", "last_error"])
          .where("kind", "=", "requests.input")
          .execute();
        expect(effects).toEqual([{ state: "done", last_error: null }]);
        const inputs = await app.resolve(InputQueueToken).list({ sessionId: session });
        expect(inputs.filter((i) => i.class === "answer")).toHaveLength(1);
      } finally {
        await app.dispose();
      }
    } finally {
      await w.dispose();
      // Materialised skills are read-only; make them removable.
      await Bun.$`chmod -R u+w ${dataDir}`.quiet().nothrow();
      await rm(dataDir, { recursive: true, force: true });
    }
  }, 10_000); // timeout: wires the whole app and drives a change to build
});
