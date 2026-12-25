import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { noopLogger } from "@livespec/contracts/fakes";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DomainError, GitErrorCode, Result } from "@livespec/contracts";
import { GitCli } from "../src/index.ts";
import { type GitServer, startGitServer } from "./support/http-git-server.ts";
import { cleanupTemp, isolatedGitEnv, makeTemp } from "./support/temp.ts";

const USER = "alice";
const TOKEN = "s3cret-token-value";

function must<T>(result: Result<T, DomainError<GitErrorCode>>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.value;
}

function readTree(dir: string): string {
  let all = "";
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    all += name + "\n";
    all += statSync(path).isDirectory() ? readTree(path) : readFileSync(path).toString("latin1");
  }
  return all;
}

let server: GitServer;
let work: string;
let git: GitCli;

beforeAll(async () => {
  const root = makeTemp();
  const home = join(root, "home");
  mkdirSync(home);
  work = join(root, "work");
  mkdirSync(work);
  git = new GitCli({ logger: noopLogger, env: isolatedGitEnv(home) });
  server = await startGitServer({ root: join(root, "srv"), username: USER, token: TOKEN });
  await server.seed("acme/app", { "README.md": "# app\n" });
});

afterAll(async () => {
  await server.stop();
  cleanupTemp();
});

describe("GitCli over authenticated smart HTTP", () => {
  test("stored origin holds no token", async () => {
    const dir = join(work, "clone-ok");
    const url = server.url("acme/app");
    must(await git.clone(url, dir, { username: USER, token: TOKEN }));
    expect(must(await git.getConfig(dir, "remote.origin.url"))).toBe(url);
    expect(readTree(join(dir, ".git"))).not.toContain(TOKEN);
  });

  test("wrong token is unauthorized", async () => {
    const dir = join(work, "clone-bad");
    const result = await git.clone(server.url("acme/app"), dir, {
      username: USER,
      token: "wrong-token-xyz",
    });
    expect(!result.ok && result.error.code).toBe("unauthorized");
    expect(!result.ok && result.error.message).not.toContain("wrong-token-xyz");
    expect(existsSync(dir)).toBe(false);
  });

  test("no prompt without credentials", async () => {
    const dir = join(work, "clone-fetch");
    must(await git.clone(server.url("acme/app"), dir, { username: USER, token: TOKEN }));
    const result = await git.fetch(dir);
    expect(!result.ok && result.error.code).toBe("unauthorized");
  }, 20_000);

  test("push with token over HTTP", async () => {
    const dir = join(work, "clone-push");
    const auth = { username: USER, token: TOKEN };
    must(await git.clone(server.url("acme/app"), dir, auth));
    await Bun.write(join(dir, "new.txt"), "hello");
    const commit = must(await git.commitAll(dir, { message: "add new" }));
    must(await git.push(dir, { url: server.url("acme/app"), branch: "main", auth }));
    expect(await server.branchHead("acme/app", "main")).toBe(commit.sha);
  });
});
