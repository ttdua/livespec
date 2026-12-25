import * as v from "valibot";
import { ok } from "@livespec/contracts";
import type { GithubHttp } from "../../src/github/http.ts";
import { describe, expect, test } from "bun:test";
import { createSandbox, fixtureMode } from "./sandbox.ts";

describe("fixtureMode", () => {
  test("replays by default", () => {
    expect(fixtureMode({})).toEqual({ kind: "replay" });
  });
  test("records with all three variables", () => {
    expect(
      fixtureMode({
        LIVESPEC_GITHUB_RECORD: "1",
        LIVESPEC_GITHUB_SANDBOX: "acme/app",
        LIVESPEC_GITHUB_USER: "me",
      }),
    ).toEqual({ kind: "record", host: "github.com", owner: "acme", name: "app", user: "me" });
  });
  test("throws when RECORD=1 lacks the others", () => {
    expect(() => fixtureMode({ LIVESPEC_GITHUB_RECORD: "1" })).toThrow("LIVESPEC_GITHUB_SANDBOX");
  });
});

describe("createSandbox", () => {
  const make = (calls: string[]) => {
    const http: GithubHttp = {
      // The answer is parsed by the schema the caller passes, as the real transport does.
      request: async (r, schema) => {
        calls.push(`${r.method} ${r.path} ${JSON.stringify(r.body ?? null)}`);
        const body = v.parse(schema, { object: { sha: "S" }, commit: { sha: "C" } });
        return ok({ kind: "ok", status: 200, headers: new Headers(), body });
      },
      all: async () => ok([]),
      graphql: async () => ok({ data: null, errors: [] }),
    };
    return createSandbox({
      http,
      repo: { owner: "acme", name: "app" },
      baseBranch: "main",
      runId: "r1",
    });
  };

  test("pushes one more commit to a branch", async () => {
    const calls: string[] = [];
    const sb = make(calls);
    const branch = await sb.nextHeadBranch();
    expect(await sb.pushTo(branch)).toBe("C");
    expect(calls).toHaveLength(4);
    expect(calls[3]).toBe(
      `PUT /repos/acme/app/contents/fixtures/r1-2.txt ${JSON.stringify({ message: "fixture r1-2", content: "Mg==", branch })}`,
    );
  });

  test("creates ref and commit per call", async () => {
    const calls: string[] = [];
    const sb = make(calls);
    expect(await sb.nextHeadBranch()).toBe("livespec-fixture/r1-1");
    expect(calls[0]).toBe("GET /repos/acme/app/git/ref/heads/main null");
    expect(calls[1]).toContain(
      'POST /repos/acme/app/git/refs {"ref":"refs/heads/livespec-fixture/r1-1","sha":"S"}',
    );
    expect(calls[2]).toContain("PUT /repos/acme/app/contents/fixtures/r1-1.txt");
    expect(calls[2]).toContain('"content":"MQ=="');
  });
});
