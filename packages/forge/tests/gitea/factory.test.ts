import * as v from "valibot";
import { nth } from "../support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { ok } from "@livespec/contracts";
import { ManualClock, noopLogger, noopTracer } from "@livespec/contracts/fakes";
import type { Connection } from "../../src/domain/account.ts";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";
import { createGiteaForgeFactory } from "../../src/gitea/factory.ts";
import { connection, NOW, REPO } from "./forge-test-kit.ts";
import { scriptedFetch } from "../rest/test-support.ts";

const github: Connection = {
  ref: "github:github.com:bob",
  forge: "github",
  host: "github.com",
  user: "bob",
  connectedAt: NOW,
};
const dana: Connection = { ...connection, user: "dana" };

function factory() {
  const script = scriptedFetch([
    {
      status: 201,
      body: { number: 5, title: "T", body: "", state: "open", labels: [], html_url: "u" },
    },
    {
      status: 200,
      body: { number: 5, title: "T", body: "", state: "open", labels: [], html_url: "u" },
    },
    { status: 200, body: [] },
  ]);
  const f = createGiteaForgeFactory({
    tokens: { token: async () => ok("t1"), fresh: async () => ok("t1"), clear() {} },
    knownTokens: createKnownTokens(),
    clock: new ManualClock(NOW),
    logger: noopLogger,
    tracer: noopTracer,
    fetch: script.fetch,
  });
  return { f, ...script };
}

describe("createGiteaForgeFactory", () => {
  test("builds a forge that marks writes on behalf of the user", async () => {
    const { f, requests } = factory();
    const forge = f.forConnection(dana);
    if (!forge.ok) throw new Error("expected a forge");
    await forge.value.createIssue(REPO, { title: "T", body: "B" });
    const sent = v.parse(v.object({ body: v.string() }), JSON.parse(nth(requests, 0).body ?? "{}"));
    expect(sent.body).toStartWith("🤖 Written by the livespec agent on behalf of @dana.");
  });

  test("a base URL with a path prefix is kept", async () => {
    const { f, requests } = factory();
    const forge = f.forConnection({ ...dana, baseUrl: "https://example.org/gitea" });
    if (!forge.ok) throw new Error("expected a forge");
    await forge.value.getIssue(REPO, 5);
    expect(nth(requests, 0).url).toBe("https://example.org/gitea/api/v1/repos/acme/app/issues/5");
  });

  test("a GitHub connection is invalid", () => {
    const r = factory().f.forConnection(github);
    expect(!r.ok && r.error.code).toBe("invalid");
  });

  test("a Gitea connection without base URL is invalid", () => {
    const { baseUrl: _, ...bare } = dana;
    const r = factory().f.forConnection(bare);
    expect(!r.ok && r.error.code).toBe("invalid");
  });
});
