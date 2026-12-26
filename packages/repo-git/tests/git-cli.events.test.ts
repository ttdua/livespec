import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { idOf, isRecord } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
} from "@livespec/contracts/fakes";
import { GitCli, RepoWorkspace, bunCommandRunner, type CommandRunner } from "../src/index.ts";
import { cliSubject } from "./support/subject.ts";
import { recordingLogger, recordingTracer, type LogEntry } from "./support/recording.ts";
import { type GitServer, startGitServer } from "./support/http-git-server.ts";
import { cleanupTemp, isolatedGitEnv, makeTemp } from "./support/temp.ts";

const USER = "alice";
const TOKEN = "s3cret-token-value";

let server: GitServer;
let root: string;
let home: string;

beforeAll(async () => {
  const temp = makeTemp();
  home = join(temp, "home");
  mkdirSync(home);
  root = join(temp, "work");
  mkdirSync(root);
  server = await startGitServer({ root: join(temp, "srv"), username: USER, token: TOKEN });
  await server.seed("acme/app", { "README.md": "# app\n" });
});

afterAll(async () => {
  await server.stop();
  cleanupTemp();
});

const PHASES = ["counting", "receiving", "resolving"];

/** Every progress event has a known phase and an integer percent, never lower than before in its phase. */
function expectOrderedProgress(events: readonly { type: string; payload: unknown }[]): void {
  const progress = events.filter((e) => e.type === "project.clone-progress");
  expect(progress.length).toBeGreaterThan(0);
  const seen = new Map<string, number>();
  for (const { payload } of progress) {
    if (!isRecord(payload)) throw new Error("progress payload is not an object");
    const { phase, percent } = payload;
    if (typeof phase !== "string" || typeof percent !== "number") {
      throw new Error("progress payload lacks phase or percent");
    }
    expect(PHASES).toContain(phase);
    expect(Number.isInteger(percent) && percent >= 0 && percent <= 100).toBe(true);
    expect(percent).toBeGreaterThanOrEqual(seen.get(phase) ?? 0);
    seen.set(phase, percent);
  }
}

test("opening a project over authenticated http publishes events without the token", async () => {
  const bus = new InMemoryEventBus();
  const entries: LogEntry[] = [];
  const tracer = recordingTracer();
  const ws = new RepoWorkspace({
    git: new GitCli({ logger: noopLogger, env: isolatedGitEnv(home) }),
    logger: recordingLogger(entries),
    tracer,
    schemes: ["http:"],
    bus,
    clock: new ManualClock(new Date("2026-01-01T00:00:00Z")),
    ids: new SequentialIdGenerator(),
  });
  const result = await ws.openProject(
    { root, owner: "acme", repo: "app" },
    {
      url: server.url("acme/app"),
      auth: { username: USER, token: TOKEN },
      events: { projectId: idOf("project", "project-1"), host: "localhost" },
    },
  );
  expect(result.ok).toBe(true);
  const events = bus.published;
  expect(events.at(-1)?.type).toBe("project.clone-finished");
  expect(events.at(-1)?.payload).toMatchObject({ outcome: "succeeded" });
  expect(events.at(-2)?.payload).toMatchObject({ phase: "resolving", percent: 100 });
  expectOrderedProgress(events);
  expect(JSON.stringify(events)).not.toContain(TOKEN);
  expect(JSON.stringify(entries)).not.toContain(TOKEN);
  expect(JSON.stringify(tracer.spans)).not.toContain(TOKEN);
});

test("aborting a hanging real clone cancels it, leaves no directory and allows a retry", async () => {
  const s = cliSubject({ runner: hangingFirstClone() });
  const bus = new InMemoryEventBus();
  const ws = new RepoWorkspace({
    git: s.git,
    logger: recordingLogger(),
    tracer: recordingTracer(),
    schemes: ["file:"],
    bus,
    clock: new ManualClock(new Date("2026-01-01T00:00:00Z")),
    ids: new SequentialIdGenerator(),
  });
  const ref = { root: s.workDir, owner: "acme", repo: "app" };
  const controller = new AbortController();
  const pending = ws.openProject(ref, {
    url: s.remoteUrl,
    signal: controller.signal,
    events: { projectId: idOf("project", "project-1"), host: "localhost" },
  });
  setTimeout(() => controller.abort(), 300);
  const result = await pending;
  expect(!result.ok && result.error.code).toBe("failed");
  expect(!result.ok && result.error.details?.cancelled).toBe(true);
  expect(existsSync(join(s.workDir, "acme", "app"))).toBe(false);
  const types = bus.published.map((e) => e.type);
  expect(types.at(-1)).toBe("project.clone-finished");
  expect(bus.published.at(-1)?.payload).toMatchObject({ outcome: "cancelled" });
  expect(types.filter((t) => t === "project.clone-finished").length).toBe(1);
  const retry = await ws.openProject(ref, { url: s.remoteUrl });
  expect(retry.ok).toBe(true);
});

/** Real runner; the first `git clone` runs through `--upload-pack "sleep 5 #"` and never ends. */
function hangingFirstClone(): CommandRunner {
  let hung = false;
  return (args, opts) => {
    const at = args.indexOf("clone");
    if (hung || at < 0) return bunCommandRunner(args, opts);
    hung = true;
    const hanging = [...args.slice(0, at + 1), "--upload-pack", "sleep 5 #", ...args.slice(at + 1)];
    return bunCommandRunner(hanging, opts);
  };
}
