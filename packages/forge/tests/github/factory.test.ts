import * as v from "valibot";
import { nth } from "../support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { ok } from "@livespec/contracts";
import { ManualClock, noopLogger, noopTracer } from "@livespec/contracts/fakes";
import type { Connection } from "../../src/domain/account.ts";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";
import { createGithubForgeFactory } from "../../src/github/factory.ts";
import { NOW, REPO } from "./forge-test-kit.ts";
import { scriptedFetch } from "../rest/test-support.ts";

const github: Connection = {
  ref: "github:github.com:bob",
  forge: "github",
  host: "github.com",
  user: "bob",
  connectedAt: NOW,
};
const gitea: Connection = {
  ...github,
  ref: "gitea:git.example:bob",
  forge: "gitea",
  host: "git.example",
};

function factory() {
  const script = scriptedFetch([
    {
      status: 201,
      body: { number: 1, title: "T", body: "", state: "open", labels: [], html_url: "u" },
    },
  ]);
  const f = createGithubForgeFactory({
    tokens: { token: async () => ok("t1"), fresh: async () => ok("t1"), clear() {} },
    knownTokens: createKnownTokens(),
    clock: new ManualClock(NOW),
    logger: noopLogger,
    tracer: noopTracer,
    fetch: script.fetch,
  });
  return { f, ...script };
}

describe("createGithubForgeFactory", () => {
  test("builds a forge that marks writes on behalf of the user", async () => {
    const { f, requests } = factory();
    const forge = f.forConnection(github);
    if (!forge.ok) throw new Error("expected a forge");
    await forge.value.createIssue(REPO, { title: "T", body: "B" });
    const sent = v.parse(v.object({ body: v.string() }), JSON.parse(nth(requests, 0).body ?? "{}"));
    expect(sent.body).toBe("🤖 Written by the livespec agent on behalf of @bob.\n\nB");
  });

  test("a Gitea connection is invalid", () => {
    const r = factory().f.forConnection(gitea);
    expect(!r.ok && r.error.code).toBe("invalid");
  });
});
