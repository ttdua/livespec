import { describe, expect, test } from "bun:test";
import { domainError, err, type ProjectId } from "@livespec/contracts";
import { file, skillMd } from "@livespec/skills/testing";
import {
  ChangesToken,
  LoggerToken,
  PacksToken,
  ProjectsToken,
  RepoWorkspaceToken,
  ShapingsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { createCloneJobStore } from "../../../apps/web/src/lib/features/projects/server/clone-job-store.ts";
import { runCloneJob } from "../../../apps/web/src/lib/features/projects/server/run-clone-job.ts";
import { connection, tokens } from "../projects/support.ts";
import { issueSource, setup } from "./support/app-setup.ts";
import { beforeNextTransaction } from "./support/before-transaction.ts";

type App = Awaited<ReturnType<typeof setup>>["app"];

async function installOtherPack(app: App): Promise<void> {
  const installed = await app.resolve(PacksToken).install({
    source: { kind: "git", url: "https://example.test/o.git", ref: "main" },
    snapshot: {
      revision: "r1",
      files: [
        file(
          "manifest.yaml",
          "name: other\nphases:\n  - id: build\n    kind: build\n    gate: self\n    checks: []\n    skills:\n      main:\n        required: [a]\n        optional: []\n    subagents: []\n    fragments: {}\nloops: {}\nlimits: {}\n",
        ),
        file("skills/a/SKILL.md", skillMd("a")),
      ],
    },
  });
  if (!installed.ok) throw new Error(installed.error.code);
}

/** Prepares what exists before the command; the result commits one holder of the project. */
type Arrange = (app: App, projectId: ProjectId) => Promise<() => Promise<Held>>;
type Held = { kind: "change" | "shaping"; id: string };

const startedChange: Arrange = async (app, projectId) => {
  const changes = app.resolve(ChangesToken);
  const created = await changes.create(
    { projectId, base: "per-ip-cap", context: { summary: "Cap per IP" } },
    "user",
  );
  if (!created.ok) throw new Error(created.error.code);
  return async () => {
    const started = await changes.start(created.value.id, "user");
    if (!started.ok) throw new Error(started.error.code);
    return { kind: "change", id: created.value.id };
  };
};

const openedShaping: Arrange = async (app, projectId) => async () => {
  const opened = await app
    .resolve(ShapingsToken)
    .open({ projectId, title: "Cap", sources: [issueSource] }, "application");
  if (!opened.ok) throw new Error(opened.error.code);
  return { kind: "shaping", id: opened.value.id };
};

const remove = (app: App, id: ProjectId) => app.resolve(ProjectsToken).remove(id);
const switchPack = (app: App, id: ProjectId) =>
  app.resolve(ProjectsToken).changeSettings(id, 1, { workflowPack: "other" });

describe("a holder committed just before the write", () => {
  test.each([
    ["removal", "started change", remove, startedChange, "project-held"],
    ["removal", "opened Shaping", remove, openedShaping, "project-held"],
    ["pack switch", "started change", switchPack, startedChange, "pack-switch-refused"],
    ["pack switch", "opened Shaping", switchPack, openedShaping, "pack-switch-refused"],
  ] as const)(
    "refuses the %s when the holder is: %s",
    async (_command, _holder, command, arrange, code) => {
      const { ts, app, bus, projectId } = await setup();
      await using _ts = ts;
      await installOtherPack(app);
      const hold = await arrange(app, projectId);
      let held: Held | undefined;
      beforeNextTransaction(ts.db, async () => {
        held = await hold();
      });

      const result = await command(app, projectId);

      if (result.ok) throw new Error("the command succeeded");
      expect(result.error.code).toBe(code);
      expect(result.error.details?.["holders"]).toEqual([
        expect.objectContaining({ kind: held?.kind, id: held?.id }),
      ]);
      const listed = await app.resolve(PacksToken).list(projectId);
      expect(result.error.details?.["holders"]).toEqual(listed.holders);
      const projects = app.resolve(ProjectsToken);
      expect(
        (await projects.list()).map((p) => [
          p.id,
          p.settings.version,
          p.settings.value.workflowPack,
        ]),
      ).toEqual([[projectId, 1, "agent-skills"]]);
      const history = await projects.history(projectId);
      expect(history.ok && history.value).toHaveLength(1);
      const types = bus.published.map((e) => e.type);
      expect(types).not.toContain("project.removed");
      expect(types).not.toContain("project.settings-changed");
      await app.dispose();
    },
    5000,
  );
});

test("a failed clone removes a held project", async () => {
  const { ts, app, projectId } = await setup();
  await using _ts = ts;
  await (
    await openedShaping(app, projectId)
  )();
  const projects = app.resolve(ProjectsToken);
  const found = await projects.get(projectId);
  if (!found.ok) throw new Error(found.error.code);
  const store = createCloneJobStore();

  await runCloneJob(
    {
      tokens: tokens(err(domainError("unauthorized", "bad token"))),
      workspace: app.resolve(RepoWorkspaceToken),
      projects,
      store,
      logger: app.resolve(LoggerToken),
    },
    found.value,
    connection,
  );

  expect(await projects.list()).toEqual([]);
  expect(store.state(projectId)?.outcome).toEqual({ failed: "unauthorized" });
  await app.dispose();
}, 5000);
