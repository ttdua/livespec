import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idOf } from "@livespec/contracts";
import {
  projectsRootsOf,
  sessionScratchOf,
} from "../../../apps/web/src/lib/server/composition/session-scratch-adapters.ts";

const silent = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silent,
};

type Deps = Parameters<typeof sessionScratchOf>[1];
type Get = Deps["settings"]["get"];
type List = Deps["projects"]["list"];
const deps = (get: Get, list: List): Deps => ({
  settings: { get },
  projects: { list },
  logger: silent,
});

const broken = () => Promise.reject(new Error("store is down"));
const settings: Get = async () => ({
  version: 1,
  value: {
    projectsRoot: "/projects",
    limits: { totalSessions: 4, shapingSessions: 1 },
    reviewerIndependence: true,
    outboxRetentionDays: 7,
  },
});
const projects: List = async () => [];

const owner = {
  id: idOf("session", "0b9f6a52-1111-4222-8333-944445555666"),
  role: "scout" as const,
  cwd: "/projects/o/r",
};

let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "scratch-adapters-"));
});
afterEach(() => rm(dataDir, { recursive: true, force: true }));

test.each([
  ["settings", broken, projects],
  ["projects", settings, broken],
])("roots cannot be read when the %s read rejects", async (_name, get, list) => {
  const d = deps(get, list);
  await expect(projectsRootsOf(d.settings, d.projects)()).rejects.toThrow("store is down");
  expect(await sessionScratchOf(dataDir, d).prepare(owner)).toMatchObject({
    ok: false,
    error: { code: "scratch-failed" },
  });
});

test("an app without a data directory makes no scratch folder and removes none", async () => {
  const scratch = sessionScratchOf(undefined, deps(broken, broken));
  for (const method of ["prepare", "reopen"] as const) {
    expect(await scratch[method](owner)).toMatchObject({
      ok: false,
      error: { code: "scratch-failed", message: "no data directory" },
    });
  }
  await scratch.remove(owner.id);
  await scratch.sweep(async () => false);
});
