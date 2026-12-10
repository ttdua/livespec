import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ProjectId } from "@livespec/contracts";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import { GitCli, RepoWorkspace } from "../src/index.ts";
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

test("opening a project over authenticated http publishes events without the token", async () => {
  const bus = new InMemoryEventBus();
  const entries: LogEntry[] = [];
  const tracer = recordingTracer();
  const ws = new RepoWorkspace({
    git: new GitCli({ env: isolatedGitEnv(home) }),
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
      events: { projectId: "project-1" as ProjectId, host: "localhost" },
    },
  );
  expect(result.ok).toBe(true);
  const events = bus.published;
  expect(events.at(-1)?.type).toBe("project.clone-finished");
  expect(events.at(-1)?.payload).toMatchObject({ outcome: "succeeded" });
  expect(events.at(-2)?.payload).toMatchObject({ phase: "resolving", percent: 100 });
  expect(JSON.stringify(events)).not.toContain(TOKEN);
  expect(JSON.stringify(entries)).not.toContain(TOKEN);
  expect(JSON.stringify(tracer.spans)).not.toContain(TOKEN);
});
