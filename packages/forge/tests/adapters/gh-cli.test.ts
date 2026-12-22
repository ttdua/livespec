import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createKnownTokens, type KnownTokens } from "../../src/domain/known-tokens.ts";
import { createGhCli } from "../../src/adapters/gh-cli.ts";

const FAKE = resolve(import.meta.dir, "../fixtures/fake-gh");

let dir: string;
let known: KnownTokens;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "fake-gh-"));
  known = createKnownTokens();
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function gh(script: { stdout?: string; stderr?: string; exit?: number }) {
  const env: Record<string, string> = {
    PATH: Bun.env.PATH ?? "/usr/bin:/bin",
    HOME: Bun.env.HOME ?? dir,
    FAKE_GH_ARGV: join(dir, "argv"),
  };
  const files: [string, string, string | undefined][] = [
    ["FAKE_GH_STDOUT", "stdout", script.stdout],
    ["FAKE_GH_STDERR", "stderr", script.stderr],
    ["FAKE_GH_EXIT", "exit", script.exit?.toString()],
  ];
  for (const [key, name, content] of files) {
    if (content === undefined) continue;
    await writeFile(join(dir, name), content);
    env[key] = join(dir, name);
  }
  return createGhCli({ command: FAKE, env, knownTokens: known });
}
const argv = () => readFile(join(dir, "argv"), "utf8").catch(() => "");

const hosts = (h: unknown) => JSON.stringify({ hosts: h });

describe("listAccounts", () => {
  test("Every account of every host is listed", async () => {
    const cli = await gh({
      stdout: hosts({
        "github.com": [
          { login: "alice", active: true, state: "success", host: "github.com" },
          { login: "bob", active: false, state: "success", host: "github.com" },
        ],
        "ghe.example": [{ login: "carol", active: true, state: "success" }],
      }),
    });
    const r = await cli.listAccounts();
    expect(r).toEqual({
      ok: true,
      value: [
        { host: "github.com", user: "alice" },
        { host: "github.com", user: "bob" },
        { host: "ghe.example", user: "carol" },
      ],
    });
    expect((await argv()).trim()).toBe("auth status --json hosts");
  });

  test("listAccounts keeps accounts in error state", async () => {
    const cli = await gh({
      stdout: hosts({ "github.com": [{ login: "bob", active: false, state: "error" }] }),
    });
    const r = await cli.listAccounts();
    expect(r.ok && r.value).toEqual([{ host: "github.com", user: "bob" }]);
  });

  test("duplicates are removed per host", async () => {
    const cli = await gh({
      stdout: hosts({
        "github.com": [{ login: "bob" }, { login: "bob" }],
        "ghe.example": [{ login: "bob" }],
      }),
    });
    const r = await cli.listAccounts();
    expect(r.ok && r.value).toEqual([
      { host: "github.com", user: "bob" },
      { host: "ghe.example", user: "bob" },
    ]);
  });

  test("gh is not installed", async () => {
    const cli = createGhCli({ command: "/nonexistent/gh", knownTokens: known });
    const r = await cli.listAccounts();
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("non-zero exit is unavailable", async () => {
    const r = await (await gh({ exit: 1 })).listAccounts();
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("Unexpected gh output", async () => {
    for (const stdout of ["not json", "[]", hosts([1]), hosts({ h: "x" })]) {
      const r = await (await gh({ stdout })).listAccounts();
      expect(!r.ok && r.error.code).toBe("invalid");
      expect(!r.ok && r.error.message).toContain("gh auth status");
    }
  });
});

describe("readToken", () => {
  test("runs exactly auth token -h <host> -u <user>", async () => {
    const cli = await gh({ stdout: "tok-bob\n" });
    const r = await cli.readToken("github.com", "bob");
    expect(r).toEqual({ ok: true, value: "tok-bob" });
    const logged = await argv();
    expect(logged.trim()).toBe("auth token -h github.com -u bob");
    expect(logged).not.toContain("tok-bob");
  });

  test("trims stdout and ignores stderr warnings", async () => {
    const cli = await gh({ stdout: "  tok  \n", stderr: "warning: something\n" });
    const r = await cli.readToken("github.com", "bob");
    expect(r.ok && r.value).toBe("tok");
  });

  test("non-zero exit is unauthorized", async () => {
    const r = await (await gh({ exit: 1, stderr: "no such user" })).readToken("h", "u");
    expect(!r.ok && r.error.code).toBe("unauthorized");
  });

  test("empty stdout is unauthorized", async () => {
    const r = await (await gh({ stdout: "\n" })).readToken("h", "u");
    expect(!r.ok && r.error.code).toBe("unauthorized");
  });

  test("a missing gh is unavailable", async () => {
    const r = await createGhCli({ command: "/nonexistent/gh", knownTokens: known }).readToken(
      "h",
      "u",
    );
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("Error output is redacted", async () => {
    known.add("ghp_secret");
    const cli = await gh({ stderr: "bad token ghp_secret here\n", exit: 1 });
    const r = await cli.readToken("github.com", "bob");
    expect(!r.ok && r.error.message).toContain("***");
    expect(!r.ok && r.error.message).not.toContain("ghp_secret");
    const l = await cli.listAccounts();
    expect(!l.ok && l.error.message).not.toContain("ghp_secret");
  });
});
