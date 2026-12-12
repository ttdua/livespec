import { ok } from "@livespec/contracts";
import type { GithubHttp, GithubRequest } from "../../src/github/http.ts";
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
  test("creates ref and commit per call", async () => {
    const calls: string[] = [];
    const http: GithubHttp = {
      request: async <T>(r: GithubRequest) => {
        calls.push(`${r.method} ${r.path} ${JSON.stringify(r.body ?? null)}`);
        // The sandbox reads only `object.sha` of the ref answer.
        const body = { object: { sha: "S" } };
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- generic T of the port; the stub answers the one shape the sandbox asks for
        return ok({ status: 200, headers: new Headers(), body: body as T });
      },
      all: async () => ok([]),
    };
    const sb = createSandbox({
      http,
      repo: { owner: "acme", name: "app" },
      baseBranch: "main",
      runId: "r1",
    });
    expect(await sb.nextHeadBranch()).toBe("livespec-fixture/r1-1");
    expect(calls[0]).toBe("GET /repos/acme/app/git/ref/heads/main null");
    expect(calls[1]).toContain(
      'POST /repos/acme/app/git/refs {"ref":"refs/heads/livespec-fixture/r1-1","sha":"S"}',
    );
    expect(calls[2]).toContain("PUT /repos/acme/app/contents/fixtures/r1-1.txt");
    expect(calls[2]).toContain('"content":"MQ=="');
  });
});
