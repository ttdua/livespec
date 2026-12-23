import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { bunCommandRunner } from "@livespec/repo-git";
import { configHooksSkipReason, recordingCommandRunner } from "@livespec/repo-git/testing";
import { discoverSkills } from "../../../src/domain/discover.ts";
import { testCodec } from "../../testing/test-codec.ts";
import { folderFetcher } from "../../../src/adapters/fetch/folder.ts";
import { gitFetcher } from "../../../src/adapters/fetch/git.ts";

const env = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};
const git = async (cwd: string, ...args: string[]) => {
  const r = await bunCommandRunner(args, { cwd, env, timeoutMs: 30_000 });
  if (r.code !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
};

let root: string;
let repo: string;
let tagSha: string;
const skill = "---\nname: x\ndescription: d\n---\nbody\n";

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "skills-git-"));
  repo = join(root, "repo");
  await mkdir(join(repo, "x"), { recursive: true });
  await git(repo, "init", "-q");
  await writeFile(join(repo, "x/SKILL.md"), skill);
  await git(repo, "add", ".");
  await git(repo, "commit", "-q", "-m", "one");
  await git(repo, "tag", "v1");
  tagSha = await git(repo, "rev-parse", "v1^{commit}");
  await writeFile(join(repo, "x/SKILL.md"), skill + "more\n");
  await git(repo, "commit", "-qam", "two");
});
afterAll(() => rm(root, { recursive: true, force: true }));

const url = () => `file://${repo}`;
const configSkip = configHooksSkipReason();
const configTitle = configSkip === null ? "" : ` (skipped: ${configSkip})`;
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

describe("git fetcher", () => {
  test("Git source at a ref", async () => {
    const f = gitFetcher({ allowedSchemes: ["file:"] });
    const r = await f.fetch({ kind: "git", url: url(), ref: "v1" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.revision).toBe(tagSha);
    expect(r.value.files.map((x) => [x.path, new TextDecoder().decode(x.bytes)])).toEqual([
      ["x/SKILL.md", skill],
    ]);
  });

  test.each([
    ["fsmonitor program", "fsmonitor.sh", "[core]\n\tfsmonitor = HOME/fsmonitor.sh\n"],
    ["hooks", "hooks/post-checkout", "[core]\n\thooksPath = HOME/hooks\n"],
    ["template hooks", "tpl/hooks/post-checkout", "[init]\n\ttemplateDir = HOME/tpl\n"],
  ])("does not run the %s of the home git config", async (_name, file, config) => {
    await expectNotRun(file, (home) => ({ ".gitconfig": config.replace("HOME", home) }));
  });

  const hooks = (home: string) =>
    `[hook "planted"]\n\tevent = post-checkout\n\tevent = reference-transaction\n\tcommand = ${home}/program.sh\n`;

  test.skipIf(configSkip !== null).each([
    ["~/.gitconfig", (home: string) => ({ ".gitconfig": hooks(home) })],
    [
      "a file ~/.gitconfig includes conditionally",
      (home: string) => ({
        ".gitconfig": `[includeIf "gitdir:/**"]\n\tpath = ${home}/included\n`,
        included: hooks(home),
      }),
    ],
  ])(`does not run a hook defined in %s${configTitle}`, async (_where, configs) => {
    await expectNotRun("program.sh", configs);
  });

  /** Fetches with a `HOME` that holds `configs` and the program `file`, which must not run. */
  async function expectNotRun(
    file: string,
    configs: (home: string) => Record<string, string>,
  ): Promise<void> {
    const home = await mkdtemp(join(root, "home-"));
    const mark = join(home, "ran");
    const program = join(home, file);
    await mkdir(dirname(program), { recursive: true });
    await writeFile(program, `#!/bin/sh\necho ran > '${mark}'\n`);
    await chmod(program, 0o755);
    for (const [name, content] of Object.entries(configs(home))) {
      await writeFile(join(home, name), content);
    }
    const before = process.env.HOME;
    process.env.HOME = home;
    try {
      const f = gitFetcher({ allowedSchemes: ["file:"] });
      expect((await f.fetch({ kind: "git", url: url(), ref: "v1" })).ok).toBe(true);
    } finally {
      if (before === undefined) delete process.env.HOME;
      else process.env.HOME = before;
    }
    expect(existsSync(mark)).toBe(false);
  }

  test("unknown ref is not-found", async () => {
    const f = gitFetcher({ allowedSchemes: ["file:"] });
    expect(code(await f.fetch({ kind: "git", url: url(), ref: "nope" }))).toBe("not-found");
  });

  test("missing repository is unreachable", async () => {
    const f = gitFetcher({ allowedSchemes: ["file:"] });
    const u = `file://${join(root, "missing")}`;
    expect(code(await f.fetch({ kind: "git", url: u, ref: "v1" }))).toBe("unreachable");
  });

  test("file: with default schemes is invalid-source", async () => {
    const runner = recordingCommandRunner();
    const f = gitFetcher({ runner });
    expect(code(await f.fetch({ kind: "git", url: url(), ref: "v1" }))).toBe("invalid-source");
    expect(runner.calls).toEqual([]);
  });

  test("Option-like ref is refused", async () => {
    const runner = recordingCommandRunner();
    const f = gitFetcher({ allowedSchemes: ["file:"], runner });
    const refs = [
      "--upload-pack=touch /tmp/x",
      "a:b",
      "x..y",
      "*",
      "a~1",
      "@{u}",
      "a b",
      "a.lock",
      "a/",
      "",
      "a\u0001b",
      "a\\b",
      "a^b",
      "a?b",
      "a[b",
    ];
    for (const ref of refs) {
      expect(code(await f.fetch({ kind: "git", url: url(), ref }))).toBe("invalid-source");
    }
    expect(runner.calls).toEqual([]);
  });

  test("Non-https URL is refused", async () => {
    const runner = recordingCommandRunner();
    const f = gitFetcher({ runner });
    for (const u of [
      "http://example.com/s.git",
      "git@host:p.git",
      "not a url",
      "https://user:tok@host/s.git",
      "https://user@host/s.git",
    ]) {
      expect(code(await f.fetch({ kind: "git", url: u, ref: "main" }))).toBe("invalid-source");
    }
    expect(runner.calls).toEqual([]);
  });

  test("git is told to allow only the configured transports", async () => {
    const seen: Record<string, string>[] = [];
    const runner = async (_args: readonly string[], opts: { env: Record<string, string> }) => {
      seen.push(opts.env);
      return { code: 1, stdout: "", stderr: "", timedOut: false };
    };
    await gitFetcher({ runner }).fetch({
      kind: "git",
      url: "https://example.com/s.git",
      ref: "main",
    });
    expect(seen[0]).toMatchObject({ GIT_ALLOW_PROTOCOL: "https" });
    await gitFetcher({ allowedSchemes: ["file:"], runner }).fetch({
      kind: "git",
      url: url(),
      ref: "main",
    });
    expect(seen[1]).toMatchObject({ GIT_ALLOW_PROTOCOL: "file" });
  });

  test("Temporary clone is removed", async () => {
    const tempDir = await mkdtemp(join(root, "tmp-"));
    const f = gitFetcher({ allowedSchemes: ["file:"], tempDir });
    expect((await f.fetch({ kind: "git", url: url(), ref: "v1" })).ok).toBe(true);
    expect(await readdir(tempDir)).toEqual([]);
    expect((await f.fetch({ kind: "git", url: url(), ref: "nope" })).ok).toBe(false);
    expect(await readdir(tempDir)).toEqual([]);
  });

  test("a timeout is unreachable", async () => {
    const f = gitFetcher({
      allowedSchemes: ["file:"],
      runner: async () => ({ code: null, stdout: "", stderr: "", timedOut: true }),
    });
    expect(code(await f.fetch({ kind: "git", url: url(), ref: "v1" }))).toBe("unreachable");
  });

  test("Hash ignores the source", async () => {
    const g = await gitFetcher({ allowedSchemes: ["file:"] }).fetch({
      kind: "git",
      url: url(),
      ref: "v1",
    });
    const folderDir = await mkdtemp(join(root, "folder-"));
    await mkdir(join(folderDir, "x"));
    await writeFile(join(folderDir, "x/SKILL.md"), skill);
    const d = await folderFetcher.fetch({ kind: "folder", path: folderDir });
    expect(g.ok && d.ok).toBe(true);
    if (!g.ok || !d.ok) return;
    const a = discoverSkills(g.value, testCodec);
    const b = discoverSkills(d.value, testCodec);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.value[0]?.contentHash).toBe(b.value[0]?.contentHash);
  });
});
