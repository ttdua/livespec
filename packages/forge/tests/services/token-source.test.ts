import { describe, expect, test } from "bun:test";
import { ManualClock } from "@livespec/contracts/fakes";
import { githubAccount, type Connection } from "../../src/domain/account.ts";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";
import { FakeGhCli, FakeTeaLogins, recordingLogger } from "../testing.ts";
import { createTokenSource, TOKEN_TTL_MS } from "../../src/services/token-source.ts";

const bob: Connection = {
  ...githubAccount({ host: "github.com", user: "bob" }),
  connectedAt: new Date("2026-12-07T00:00:00Z"),
};
const reads = (gh: FakeGhCli) => gh.calls.filter((c) => c[0] === "readToken");

function setup() {
  const gh = new FakeGhCli();
  const clock = new ManualClock(new Date("2026-12-07T00:00:00Z"));
  const knownTokens = createKnownTokens();
  const { logger, records } = recordingLogger();
  const tokens = createTokenSource({ gh, tea: new FakeTeaLogins(), clock, logger, knownTokens });
  gh.setToken("github.com", "bob", "tok-bob-1");
  return { gh, clock, knownTokens, records, tokens };
}

describe("token source", () => {
  test("a rejected read does not poison the cache", async () => {
    const gh = new FakeGhCli();
    gh.setToken("github.com", "bob", "tok");
    const original = gh.readToken.bind(gh);
    let first = true;
    gh.readToken = (h, u) => {
      if (first) {
        first = false;
        return Promise.reject(new Error("boom tok"));
      }
      return original(h, u);
    };
    const clock = new ManualClock(new Date("2026-12-07T00:00:00Z"));
    const { logger } = recordingLogger();
    const tokens = createTokenSource({
      gh,
      tea: new FakeTeaLogins(),
      clock,
      logger,
      knownTokens: createKnownTokens(),
    });
    const a = await tokens.token(bob);
    expect(!a.ok && a.error.code).toBe("unavailable");
    expect(JSON.stringify(a)).not.toContain("boom");
    const b = await tokens.token(bob);
    expect(b.ok && b.value).toBe("tok");
  });

  test("TTL is five minutes", () => expect(TOKEN_TTL_MS).toBe(300_000));

  test("Active gh account does not matter", async () => {
    const { gh, tokens } = setup();
    gh.setAccounts([
      { host: "github.com", user: "alice" },
      { host: "github.com", user: "bob" },
    ]);
    gh.setActive("github.com", "alice");
    gh.setToken("github.com", "alice", "tok-alice");
    const r = await tokens.token(bob);
    expect(r.ok && r.value).toBe("tok-bob-1");
    expect(gh.calls).toEqual([["readToken", "github.com", "bob"]]);
  });

  test("Switching the active account keeps the token", async () => {
    const { gh, clock, tokens } = setup();
    gh.setActive("github.com", "alice");
    await tokens.token(bob);
    gh.setActive("github.com", "bob");
    gh.setToken("github.com", "alice", "tok-alice");
    const again = await tokens.token(bob);
    expect(again.ok && again.value).toBe("tok-bob-1");
    clock.advance(TOKEN_TTL_MS);
    gh.setActive("github.com", "alice");
    const later = await tokens.token(bob);
    expect(later.ok && later.value).toBe("tok-bob-1");
  });

  test("Cached within five minutes", async () => {
    const { gh, clock, tokens } = setup();
    await tokens.token(bob);
    clock.advance(299_000);
    await tokens.token(bob);
    expect(reads(gh)).toHaveLength(1);
  });

  test("Re-read after five minutes", async () => {
    const { gh, clock, tokens } = setup();
    await tokens.token(bob);
    gh.setToken("github.com", "bob", "tok-bob-2");
    clock.advance(300_000);
    const r = await tokens.token(bob);
    expect(reads(gh)).toHaveLength(2);
    expect(r.ok && r.value).toBe("tok-bob-2");
  });

  test("Concurrent requests share one read", async () => {
    const { gh, tokens } = setup();
    const release = gh.hold();
    const a = tokens.token(bob);
    const b = tokens.token(bob);
    release();
    const [ra, rb] = await Promise.all([a, b]);
    expect(reads(gh)).toHaveLength(1);
    expect(ra).toEqual(rb);
    expect(ra.ok && ra.value).toBe("tok-bob-1");
  });

  test("failed read is not cached", async () => {
    const { gh, tokens } = setup();
    gh.failToken("github.com", "bob", "unavailable");
    const first = await tokens.token(bob);
    expect(!first.ok && first.error.code).toBe("unavailable");
    const second = await tokens.token(bob);
    expect(second.ok).toBe(false);
    expect(reads(gh)).toHaveLength(2);
  });

  test("gh has no token for the user", async () => {
    const { gh, tokens } = setup();
    gh.failToken("github.com", "bob", "unauthorized");
    const r = await tokens.token(bob);
    expect(!r.ok && r.error.code).toBe("unauthorized");
  });

  test("fresh bypasses and replaces the cache", async () => {
    const { gh, tokens } = setup();
    await tokens.token(bob);
    gh.setToken("github.com", "bob", "tok-bob-2");
    const f = await tokens.fresh(bob);
    expect(f.ok && f.value).toBe("tok-bob-2");
    const after = await tokens.token(bob);
    expect(after.ok && after.value).toBe("tok-bob-2");
    expect(reads(gh)).toHaveLength(2);
  });

  test("stale pending read does not overwrite fresh", async () => {
    const { gh, tokens } = setup();
    const releaseOld = gh.hold();
    const old = tokens.token(bob);
    const releaseFresh = gh.hold();
    gh.setToken("github.com", "bob", "tok-fresh");
    const fresh = tokens.fresh(bob);
    releaseFresh();
    await fresh;
    gh.setToken("github.com", "bob", "tok-stale");
    releaseOld();
    await old;
    const r = await tokens.token(bob);
    expect(r.ok && r.value).toBe("tok-fresh");
  });

  test("stale failed read does not evict the fresh entry", async () => {
    const { gh, tokens } = setup();
    const releaseOld = gh.hold();
    const old = tokens.token(bob);
    const releaseFresh = gh.hold();
    const fresh = tokens.fresh(bob);
    releaseFresh();
    await fresh;
    gh.failToken("github.com", "bob", "unavailable");
    releaseOld();
    await old;
    gh.calls.length = 0;
    const r = await tokens.token(bob);
    expect(r.ok && r.value).toBe("tok-bob-1");
    expect(gh.calls).toEqual([]);
  });

  test("read tokens are known, even after expiry; clear empties both", async () => {
    const { gh, clock, knownTokens, tokens } = setup();
    await tokens.token(bob);
    gh.setToken("github.com", "bob", "tok-bob-2");
    clock.advance(TOKEN_TTL_MS);
    await tokens.token(bob);
    expect(knownTokens.list()).toEqual(["tok-bob-1", "tok-bob-2"]);
    tokens.clear();
    expect(knownTokens.list()).toEqual([]);
    gh.calls.length = 0;
    await tokens.token(bob);
    expect(reads(gh)).toHaveLength(1);
  });

  test("Logs hold no token", async () => {
    const { records, tokens } = setup();
    await tokens.token(bob);
    await tokens.fresh(bob);
    expect(records.length).toBeGreaterThan(0);
    expect(JSON.stringify(records)).not.toContain("tok-bob");
  });
});
