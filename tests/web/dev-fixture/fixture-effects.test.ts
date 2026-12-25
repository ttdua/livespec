import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import type { Scope } from "@livespec/di";
import { ISSUE_LINK_EFFECT } from "@livespec/inputs";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  fixtureEffectKind,
  seedFailedEffect,
} from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-effects.ts";
import { resetFixtureState } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts";
import {
  devFixtureAdapters,
  fixtureHandles,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";
import {
  ClockToken,
  FailedEffectsToken,
  StoreToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

let dir = "";
let app: Scope | undefined;

afterEach(async () => {
  await app?.dispose();
  app = undefined;
  await rm(dir, { recursive: true, force: true });
});

async function compose(): Promise<Scope> {
  dir = await mkdtemp(join(tmpdir(), "livespec-fixture-effects-"));
  const adapters = devFixtureAdapters({ LIVESPEC_DEV_FIXTURE: "1" });
  const { forge, forgeFactories, git, clock, environment, modelRegistry } = adapters;
  app = await composeApp(
    testAppConfig({ dataDir: dir, storage: { databasePath: join(dir, "l.db") } }),
    {
      input: { argv: [], env: {}, platform: process.platform, home: "/home/u" },
      home: "/home/u",
      env: {},
      keychain: new InMemoryKeychain(),
      ui: {
        dialogItemSources: adapters.dialogItemSources,
        ...(adapters.effectHandlers === undefined
          ? {}
          : { effectHandlers: adapters.effectHandlers }),
      },
      ...(forge === undefined ? {} : { forge }),
      ...(forgeFactories === undefined ? {} : { forgeFactories }),
      ...(git === undefined ? {} : { git }),
      ...(clock === undefined ? {} : { clock }),
      ...(environment === undefined ? {} : { environment }),
      ...(modelRegistry === undefined ? {} : { modelRegistry }),
    },
  );
  return app;
}

const effectRows = (scope: Scope) =>
  scope.resolve(StoreToken).selectFrom("store_effects").selectAll().execute();

describe("Dev fixture effects", () => {
  test("dev fixture effect can be seeded failed", async () => {
    const scope = await compose();
    const failed = scope.resolve(FailedEffectsToken);
    await seedFailedEffect(scope.resolve(StoreToken), scope.resolve(ClockToken), {
      key: "fixture:1",
      lastError: "forge unavailable",
    });
    expect(await failed.list()).toMatchObject([
      { kind: fixtureEffectKind, idempotencyKey: "fixture:1", lastError: "forge unavailable" },
    ]);
    const [row] = await failed.list();
    expect(await failed.retry(row?.id ?? 0)).toBe(true);
    expect(await failed.list()).toEqual([]);
    expect((await effectRows(scope)).map((r) => r.state)).toEqual(["done"]);
  });

  test("the fixture reset removes fixture effects only", async () => {
    const scope = await compose();
    const db = scope.resolve(StoreToken);
    const clock = scope.resolve(ClockToken);
    await seedFailedEffect(db, clock, { key: "fixture:1", lastError: "x" });
    await resetFixtureState(scope, fixtureHandles());
    expect(await effectRows(scope)).toEqual([]);
  });

  test("the fixture reset removes shipments and their effects", async () => {
    const scope = await compose();
    const db = scope.resolve(StoreToken);
    const now = scope.resolve(ClockToken).now().getTime();
    await db
      .insertInto("shipment")
      .values({
        change_id: "c-1",
        project_id: "p-1",
        request_id: "r-1",
        approved_head: null,
        version: 1,
        stage: "publishing",
        pull: null,
        merge_sha: null,
        problem: null,
      })
      .execute();
    await db
      .insertInto("store_effects")
      .values({
        kind: "shipping.clean-up",
        idempotency_key: "change:c-1:clean-up",
        payload: "{}",
        state: "failed",
        consecutive_failures: 3,
        next_attempt_at: now,
        last_error: "x",
        created_at: now,
        updated_at: now,
      })
      .execute();
    await resetFixtureState(scope, fixtureHandles());
    expect(await db.selectFrom("shipment").selectAll().execute()).toEqual([]);
    expect(await effectRows(scope)).toEqual([]);
  });

  test("the fixture reset removes the effects of the removed issue links", async () => {
    const scope = await compose();
    const now = scope.resolve(ClockToken).now().getTime();
    await scope
      .resolve(StoreToken)
      .insertInto("store_effects")
      .values({
        kind: ISSUE_LINK_EFFECT,
        idempotency_key: "routing:p-1:m-1:1:c-1:12",
        payload: "{}",
        state: "failed",
        consecutive_failures: 3,
        next_attempt_at: now,
        last_error: "x",
        created_at: now,
        updated_at: now,
      })
      .execute();
    await resetFixtureState(scope, fixtureHandles());
    expect(await effectRows(scope)).toEqual([]);
  });
});

describe("Failed effects dev adapters", () => {
  test("the fixture flag contributes the fixture handler and counts failed effects reads", () => {
    const on = devFixtureAdapters({ LIVESPEC_DEV_FIXTURE: "1" });
    expect(on.effectHandlers?.map((c) => c.module)).toEqual(["dev-fixture"]);
    expect(on.decorateSettingsServices?.failedEffects).toBeDefined();
    expect(devFixtureAdapters({}).effectHandlers).toBeUndefined();
  });
});
