import { Database } from "bun:sqlite";
import { verifyFakes } from "./verify-fakes.ts";
import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  noopLogger,
  noopTracer,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { forgeMigrations } from "@livespec/forge";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { createTestStore } from "@livespec/store/testing";
import {
  AccountDirectoryToken,
  ForgeConnectionsToken,
  ScopeCheckToken,
  TokenSourceToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";

const GH = "ghp_SECRET_1";
const GITEA = "gitea_SECRET_2";

describe("forge tokens", () => {
  test("Database holds no token", async () => {
    await using ts = await createTestStore<AppDatabase>({ modules: [forgeMigrations] });
    const forge = fakeForgeAdapters();
    forge.gh.setAccounts([{ host: "github.com", user: "bob" }]);
    forge.gh.setToken("github.com", "bob", GH);
    forge.tea.set([{ name: "work", url: "https://git.example", user: "dana", token: GITEA }]);
    const app = wireApp({
      bus: new InMemoryEventBus(),
      store: ts.db,
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
      logger: noopLogger,
      tracer: noopTracer,
      forge,
      git: new InMemoryGit(),
      ...verifyFakes(),
      skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    });
    const connections = app.resolve(ForgeConnectionsToken);
    expect((await connections.connect("github:github.com:bob")).ok).toBe(true);
    expect((await connections.connect("gitea:git.example:work")).ok).toBe(true);
    const tokens = app.resolve(TokenSourceToken);
    for (const c of await connections.list()) expect((await tokens.token(c)).ok).toBe(true);
    const check = app.resolve(ScopeCheckToken);
    for (const c of await connections.list()) expect((await check.check(c)).ok).toBe(true);
    expect(forge.knownTokens.list()).toContain(GH);
    expect(forge.knownTokens.list()).toContain(GITEA);
    app.resolve(AccountDirectoryToken);

    const raw = new Database(ts.path);
    const names = raw
      .query<{ name: string }, []>("select name from sqlite_master where type = 'table'")
      .all();
    expect(names.length).toBeGreaterThan(1);
    for (const { name } of names) {
      const text = JSON.stringify(raw.query(`select * from "${name}"`).all());
      expect(text).not.toContain(GH);
      expect(text).not.toContain(GITEA);
    }
    raw.run("pragma wal_checkpoint(TRUNCATE)");
    raw.close();
    const bytes = (await readFile(ts.path)).toString("latin1");
    expect(bytes).not.toContain(GH);
    expect(bytes).not.toContain(GITEA);
    await app.dispose();
  });
});
