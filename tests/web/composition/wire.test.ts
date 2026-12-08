import { describe, expect, test } from "bun:test";
import {
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { docsMigrations } from "@livespec/durable-docs";
import { forgeMigrations } from "@livespec/forge";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { createTestStore } from "@livespec/store/testing";
import {
  AccountDirectoryToken,
  ClockToken,
  DurableDocsToken,
  ForgeConnectionsToken,
  IdGeneratorToken,
  ScopeCheckToken,
  TokenSourceToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";

describe("wireApp", () => {
  test("container from fakes", async () => {
    await using ts = await createTestStore<AppDatabase>({
      modules: [forgeMigrations, docsMigrations],
    });
    const clock = new ManualClock(new Date(0));
    const app = wireApp({
      store: ts.db,
      clock,
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
    });
    expect(app.resolve(ClockToken)).toBe(clock);
    app.resolve(AccountDirectoryToken);
    app.resolve(ForgeConnectionsToken);
    app.resolve(TokenSourceToken);
    app.resolve(ScopeCheckToken);
    app.resolve(DurableDocsToken);
    expect(app.resolve(IdGeneratorToken).next("change") as string).toBe("change-1");
    await app.dispose();
  });

  test("store is closed last", async () => {
    await using ts = await createTestStore<AppDatabase>({
      modules: [forgeMigrations, docsMigrations],
    });
    const order: string[] = [];
    const destroy = ts.db.destroy.bind(ts.db);
    ts.db.destroy = async () => {
      order.push("store");
      await destroy();
    };
    const app = wireApp({
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: { ...noopLogger, close: () => void order.push("logger") },
      tracer: noopTracer,
      forge: fakeForgeAdapters(),
    });
    await app.dispose();
    expect(order).toEqual(["logger", "store"]);
    await expect(ts.db.selectFrom("store_effects").selectAll().execute()).rejects.toThrow();
  });

  test("token cache and known tokens are cleared on dispose", async () => {
    await using ts = await createTestStore<AppDatabase>({
      modules: [forgeMigrations, docsMigrations],
    });
    const forge = fakeForgeAdapters();
    forge.gh.setToken("github.com", "bob", "ghp_X");
    const app = wireApp({
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge,
    });
    const conn = {
      ref: "github:github.com:bob",
      forge: "github",
      host: "github.com",
      user: "bob",
      connectedAt: new Date(0),
    } as const;
    await app.resolve(TokenSourceToken).token(conn);
    expect(forge.knownTokens.list()).toEqual(["ghp_X"]);
    await app.dispose();
    expect(forge.knownTokens.list()).toEqual([]);
  });
});
