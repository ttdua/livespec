// Records packages/forge/tests/fixtures/gitea/contract.json against a throwaway Gitea container.
// Usage: bun packages/forge/scripts/record-gitea.ts   (needs Docker; writes only to the container)
import { randomBytes } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import * as v from "valibot";

const IMAGE = "gitea/gitea:1.27.3";
const USER = "livespec";
const REPO = "sandbox";
const TIMEOUT_MS = 15 * 60_000;
const FIXTURE = new URL("../tests/fixtures/gitea/contract.json", import.meta.url).pathname;
const TMP = `${FIXTURE}.tmp`;
const TEST_FILE = new URL("../tests/gitea/contract.test.ts", import.meta.url).pathname;
const ROOT = new URL("../../..", import.meta.url).pathname;

const CassetteSchema = v.object({
  exchanges: v.array(
    v.object({
      request: v.object({
        method: v.string(),
        path: v.string(),
        body: v.optional(v.record(v.string(), v.unknown())),
      }),
    }),
  ),
});
const CommitsSchema = v.array(v.object({ commit: v.object({ message: v.string() }) }));

type Run = { readonly code: number; readonly out: string };

async function docker(args: readonly string[], inherit = false): Promise<Run> {
  const proc = Bun.spawn(["docker", ...args], {
    stdout: inherit ? "inherit" : "pipe",
    stderr: inherit ? "inherit" : "pipe",
  });
  const out = inherit ? "" : await new Response(proc.stdout).text();
  const code = await proc.exited;
  return { code, out: out.trim() };
}

async function freePort(): Promise<number> {
  const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const port = server.port;
  server.stop(true);
  return port;
}

async function waitForGitea(baseUrl: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const res = await fetch(`${baseUrl}/api/v1/version`).catch(() => undefined);
    if (res?.status === 200) return;
    await Bun.sleep(500);
  }
  throw new Error("Gitea did not become ready within 60 s");
}

async function api(baseUrl: string, token: string, path: string, init?: RequestInit) {
  return fetch(`${baseUrl}/api/v1${path}`, {
    ...init,
    headers: { Authorization: `token ${token}`, "Content-Type": "application/json" },
  });
}

/** Squash commit on main must carry the recorded merge title. */
async function checkMergeTitle(baseUrl: string, token: string): Promise<boolean> {
  const cassette = v.parse(CassetteSchema, await Bun.file(TMP).json());
  const merge = cassette.exchanges.find(
    (e) => e.request.method === "POST" && /\/pulls\/\d+\/merge$/.test(e.request.path),
  );
  const title = merge?.request.body?.merge_title_field;
  const message = merge?.request.body?.merge_message_field;
  if (typeof title !== "string") {
    process.stderr.write("merge-title check: no recorded merge request with merge_title_field\n");
    return false;
  }
  process.stdout.write(
    `merge-title check: request carries merge_title_field=${JSON.stringify(title)}, merge_message_field ${typeof message === "string" ? "present" : "MISSING"}\n`,
  );
  const res = await api(baseUrl, token, `/repos/${USER}/${REPO}/commits?sha=main&limit=50`);
  const commits = v.parse(CommitsSchema, await res.json());
  const found = commits.some((c) => c.commit.message.split("\n")[0] === title);
  process.stdout.write(
    `merge-title check: squash commit on main with title ${JSON.stringify(title)}: ${found ? "FOUND" : "NOT FOUND"}\n`,
  );
  return found && typeof message === "string";
}

/** The running `bun test` child, so cleanup can stop it. */
let testProc: ReturnType<typeof Bun.spawn> | undefined;

async function record(container: string, port: number): Promise<number> {
  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForGitea(baseUrl);
  const password = randomBytes(18).toString("hex");
  const exec = (args: string[]) => docker(["exec", "-u", "git", container, "gitea", ...args]);
  const created = await exec([
    "admin",
    "user",
    "create",
    "--username",
    USER,
    "--password",
    password,
    "--email",
    `${USER}@example.invalid`,
    "--admin",
    "--must-change-password=false",
  ]);
  if (created.code !== 0) throw new Error("gitea admin user create failed");
  const minted = await exec([
    "admin",
    "user",
    "generate-access-token",
    "--username",
    USER,
    "--token-name",
    "rec",
    "--scopes",
    "all",
    "--raw",
  ]);
  const token = minted.out.split("\n").pop()?.trim() ?? "";
  if (minted.code !== 0 || token === "") throw new Error("gitea generate-access-token failed");
  const repo = await api(baseUrl, token, "/user/repos", {
    method: "POST",
    body: JSON.stringify({ name: REPO, auto_init: true, default_branch: "main" }),
  });
  if (repo.status !== 201)
    throw new Error(`creating the sandbox repository answered ${repo.status}`);

  const test = Bun.spawn(["bun", "test", "--timeout", "180000", TEST_FILE], {
    cwd: ROOT,
    stdout: "inherit",
    stderr: "inherit",
    env: {
      ...process.env,
      LIVESPEC_GITEA_RECORD: "1",
      LIVESPEC_GITEA_BASE_URL: baseUrl,
      LIVESPEC_GITEA_USER: USER,
      LIVESPEC_GITEA_REPO: `${USER}/${REPO}`,
      LIVESPEC_GITEA_TOKEN: token,
    },
  });
  testProc = test;
  const code = await test.exited;
  if (code !== 0) {
    await rm(TMP, { force: true });
    return code;
  }
  const titleOk = await checkMergeTitle(baseUrl, token);
  if (!titleOk) {
    process.stderr.write("merge-title check FAILED\n");
    await rm(TMP, { force: true });
    return 2;
  }
  await rename(TMP, FIXTURE);
  return 0;
}

async function main(): Promise<number> {
  if ((await docker(["info"])).code !== 0)
    throw new Error("docker info failed: is Docker running?");
  const pull = await docker(["pull", IMAGE]);
  if (pull.code !== 0) throw new Error(`docker pull ${IMAGE} failed`);

  const container = `livespec-gitea-rec-${Date.now().toString(36)}`;
  const port = await freePort();
  let launching: Promise<unknown> = Promise.resolve();
  let cleaning: Promise<void> | undefined;
  const cleanup = (): Promise<void> => {
    cleaning ??= (async () => {
      testProc?.kill();
      await rm(TMP, { force: true });
      // A signal during `docker run` must wait for the container to exist before removing it.
      await launching.catch(() => undefined);
      await docker(["rm", "-f", container]);
    })();
    return cleaning;
  };
  const onSignal = () => void cleanup().finally(() => process.exit(130));
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  const timer = setTimeout(() => {
    process.stderr.write("record-gitea: aborted after 15 minutes\n");
    void cleanup().finally(() => process.exit(1));
  }, TIMEOUT_MS);
  try {
    const starting = docker([
      "run",
      "-d",
      "--rm",
      "--name",
      container,
      "-p",
      `127.0.0.1:${port}:3000`,
      "-e",
      "GITEA__security__INSTALL_LOCK=true",
      "-e",
      "GITEA__database__DB_TYPE=sqlite3",
      "-e",
      `GITEA__server__ROOT_URL=http://127.0.0.1:${port}/`,
      "-e",
      "GITEA__service__DISABLE_REGISTRATION=true",
      IMAGE,
    ]);
    launching = starting;
    const run = await starting;
    if (run.code !== 0) throw new Error("docker run failed");
    return await record(container, port);
  } finally {
    clearTimeout(timer);
    await cleanup();
  }
}

try {
  process.exitCode = await main();
} catch (e: unknown) {
  process.stderr.write(`${e instanceof Error ? e.message : "record-gitea failed"}\n`);
  process.exitCode = 1;
}
