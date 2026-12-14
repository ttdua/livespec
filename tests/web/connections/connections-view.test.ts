import { describe, expect, test } from "bun:test";
import { idOf, ok } from "@livespec/contracts";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import {
  createAccountDirectory,
  createForgeConnections,
  createScopeCheck,
  createTokenSource,
  type ListedConnection,
} from "@livespec/forge";
import {
  fakeForgeAdapters,
  InMemoryConnectionRepository,
  recordingLogger,
} from "@livespec/forge/testing";
import { createConnectionsView } from "../../../apps/web/src/lib/features/connections/server/connections-view.ts";

const GH = "github:github.com:octo";
const GH2 = "github:github.com:hub";

class GatedRepository extends InMemoryConnectionRepository {
  gate: Promise<void> | undefined;
  override async list(): Promise<readonly ListedConnection[]> {
    const rows = await super.list();
    await this.gate;
    return rows;
  }
}

function setup() {
  const forge = fakeForgeAdapters();
  forge.gh.setAccounts([
    { host: "github.com", user: "octo" },
    { host: "github.com", user: "hub" },
  ]);
  forge.gh.setToken("github.com", "octo", "tok-o");
  forge.gh.setToken("github.com", "hub", "tok-h");
  forge.githubScopes.set("github.com", ok(["repo", "read:org"]));
  const repo = new GatedRepository();
  const bus = new InMemoryEventBus();
  const clock = new ManualClock(new Date(0));
  const ids = new SequentialIdGenerator();
  const { logger } = recordingLogger();
  const directory = createAccountDirectory({ gh: forge.gh, tea: forge.tea });
  const connections = createForgeConnections({ directory, repo, clock, logger, bus, ids });
  const tokens = createTokenSource({
    gh: forge.gh,
    tea: forge.tea,
    clock,
    logger,
    knownTokens: forge.knownTokens,
  });
  const scopeCheck = createScopeCheck({
    tokens,
    githubScopes: forge.githubScopes,
    giteaProbe: forge.giteaProbe,
    logger,
    repo,
    clock,
    bus,
    ids,
  });
  const view = createConnectionsView({ directory, connections, scopeCheck, bus });
  return { forge, repo, bus, view };
}

describe("ConnectionsView", () => {
  test("Connected accounts are not offered", async () => {
    const { view } = setup();
    expect((await view.accounts()).accounts.map((a) => a.ref)).toEqual([GH, GH2]);
    await view.connect(GH);
    expect((await view.accounts()).accounts.map((a) => a.ref)).toEqual([GH2]);
  });

  test("a gh failure stays in accounts()", async () => {
    const { view, forge } = setup();
    forge.gh.failList("unavailable");
    const list = await view.accounts();
    expect(list.accounts).toEqual([]);
    expect(list.failures.map((f) => f.error.code)).toEqual(["unavailable"]);
  });

  test("connect returns the connection with its report", async () => {
    const { view } = setup();
    const r = await view.connect(GH);
    expect(r.ok && r.value.connection.scope?.report.status).toBe("ok");
    expect(r.ok && r.value.checkFailure).toBeUndefined();
  });

  test("connect with a check failure returns the connection and the failure", async () => {
    const { view, forge } = setup();
    forge.gh.failToken("github.com", "octo", "unauthorized");
    const r = await view.connect(GH);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.connection.ref).toBe(GH);
    expect(r.value.connection.scope).toBeUndefined();
    expect(r.value.checkFailure).toBe("unauthorized");
  });

  test("connect with an unknown ref is not-found and stores nothing", async () => {
    const { view } = setup();
    const r = await view.connect("github:github.com:nobody");
    expect(!r.ok && r.error.code).toBe("not-found");
    expect((await view.list()).connections).toEqual([]);
  });

  test("a failed check keeps the previous report", async () => {
    const { view, forge } = setup();
    await view.connect(GH);
    forge.gh.failToken("github.com", "octo", "unavailable");
    const r = await view.check(GH);
    expect(r.failure).toBe("unavailable");
    expect(r.list.connections[0]?.scope?.report.status).toBe("ok");
  });

  test("check of an unknown ref reports not-found", async () => {
    const { view } = setup();
    expect((await view.check("github:github.com:nobody")).failure).toBe("not-found");
  });

  test("version counts forge.connection-changed events and list().version equals it", async () => {
    const { view } = setup();
    expect(view.version()).toBe(0);
    await view.connect(GH);
    const after = view.version();
    expect(after).toBeGreaterThan(0);
    expect((await view.list()).version).toBe(after);
  });

  test("an event during the store read leaves list().version at the older value", async () => {
    const { view, repo, bus } = setup();
    await view.connect(GH);
    const before = view.version();
    let release = () => {};
    repo.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = view.list();
    await bus.publish([
      {
        id: idOf("event", "late"),
        type: "forge.connection-changed",
        occurredAt: new Date(0),
        payload: { connectionKey: GH },
      },
    ]);
    release();
    expect((await pending).version).toBe(before);
    expect(view.version()).toBe(before + 1);
  });
});
