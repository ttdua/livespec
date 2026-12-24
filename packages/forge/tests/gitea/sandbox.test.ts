import * as v from "valibot";
import { describe, expect, test } from "bun:test";
import { err, ok } from "@livespec/contracts";
import type { GiteaHttp, GiteaRequest } from "../../src/gitea/http.ts";
import { createGiteaSandbox, giteaFixtureMode, giteaHygiene } from "./sandbox.ts";

const env = {
  LIVESPEC_GITEA_RECORD: "1",
  LIVESPEC_GITEA_BASE_URL: "http://127.0.0.1:3001/",
  LIVESPEC_GITEA_USER: "livespec",
  LIVESPEC_GITEA_REPO: "livespec/sandbox",
  LIVESPEC_GITEA_TOKEN: "t",
};

describe("giteaFixtureMode", () => {
  test("replays by default", () => {
    expect(giteaFixtureMode({})).toEqual({ kind: "replay" });
  });
  test("records with all five variables, host from the base URL", () => {
    expect(giteaFixtureMode(env)).toEqual({
      kind: "record",
      baseUrl: "http://127.0.0.1:3001/",
      host: "127.0.0.1:3001",
      owner: "livespec",
      name: "sandbox",
      user: "livespec",
      token: "t",
    });
  });
  test("throws naming the variables when one is missing", () => {
    const { LIVESPEC_GITEA_TOKEN: _drop, ...rest } = env;
    expect(() => giteaFixtureMode(rest)).toThrow("LIVESPEC_GITEA_TOKEN");
  });
});

/** `request` is the only call the sandbox makes; `all` is never reached. */
const stubHttp = (record: (r: GiteaRequest) => void): GiteaHttp => ({
  request: async (r, schema) => {
    record(r);
    const body = v.parse(schema, { commit: { sha: "c1" } });
    return ok({ kind: "ok", status: 201, headers: new Headers(), body });
  },
  all: async () => err({ code: "unavailable", message: "unused" }),
});

const failingHttp: GiteaHttp = {
  request: async () => err({ code: "unavailable", message: "down" }),
  all: async () => err({ code: "unavailable", message: "unused" }),
};

describe("createGiteaSandbox", () => {
  const make = (calls: GiteaRequest[]) =>
    createGiteaSandbox({
      http: stubHttp((r) => {
        calls.push(r);
      }),
      repo: { owner: "livespec", name: "sandbox" },
      baseBranch: "main",
      runId: "r1",
    });

  test("commits a file on a new branch per call", async () => {
    const calls: GiteaRequest[] = [];
    const sb = make(calls);
    expect(await sb.nextHeadBranch()).toBe("livespec-fixture/r1-1");
    expect(await sb.nextHeadBranch()).toBe("livespec-fixture/r1-2");
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: "/repos/livespec/sandbox/contents/fixtures/r1-1.txt",
      body: {
        branch: "main",
        new_branch: "livespec-fixture/r1-1",
        message: "fixture r1-1",
        content: "MQ==",
      },
    });
    expect(calls[1]?.path).toBe("/repos/livespec/sandbox/contents/fixtures/r1-2.txt");
  });

  test("pushes one more commit to a branch", async () => {
    const calls: GiteaRequest[] = [];
    const sb = make(calls);
    const branch = await sb.nextHeadBranch();
    expect(await sb.pushTo(branch)).toBe("c1");
    expect(calls[1]?.path).toBe("/repos/livespec/sandbox/contents/fixtures/r1-2.txt");
    expect(calls[1]?.body).toEqual({ branch, message: "fixture r1-2", content: "Mg==" });
  });

  test("a failed request throws", async () => {
    const sb = createGiteaSandbox({
      http: failingHttp,
      repo: { owner: "livespec", name: "sandbox" },
      baseBranch: "main",
      runId: "r1",
    });
    await expect(sb.nextHeadBranch()).rejects.toThrow("sandbox setup failed");
  });
});

describe("giteaHygiene", () => {
  test("keeps only the sandbox repo and redacts emails", () => {
    const body = [
      { full_name: "livespec/sandbox", owner: { email: "a@b.c" } },
      { full_name: "other/secret" },
    ];
    const out = giteaHygiene("livespec/sandbox")({
      request: { method: "GET", path: "/api/v1/user/repos?limit=50&page=1" },
      response: { status: 200, headers: {}, body },
    });
    expect(out.response.body).toEqual([
      { full_name: "livespec/sandbox", owner: { email: "redacted@example.invalid" } },
    ]);
  });
});
