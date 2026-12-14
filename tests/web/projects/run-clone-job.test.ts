import { describe, expect, test } from "bun:test";
import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import { createCloneJobs } from "../../../apps/web/src/lib/features/projects/server/clone-jobs.ts";
import { subscribeCloneProgress } from "../../../apps/web/src/lib/features/projects/server/clone-progress.ts";
import { runCloneJob } from "../../../apps/web/src/lib/features/projects/server/run-clone-job.ts";
import {
  CLONE_DIR,
  cloneSetup,
  connection,
  pausedGit,
  project,
  removable,
  tokens,
} from "./support.ts";

const unauthorized: Result<string, DomainError<"unauthorized">> = err(
  domainError("unauthorized", "no"),
);

describe("runCloneJob", () => {
  test("success ends succeeded and keeps the project", async () => {
    const s = cloneSetup();
    const r = removable();
    await runCloneJob({ ...s, tokens: tokens(), projects: r.projects }, project, connection);
    expect(s.store.state(project.id)).toEqual({ outcome: "succeeded" });
    expect(r.removed).toEqual([]);
    expect((await s.git.status(CLONE_DIR)).ok).toBe(true);
  });

  test("Reuse ends without events", async () => {
    const s = cloneSetup();
    const r = removable();
    const deps = { ...s, tokens: tokens(), projects: r.projects };
    await runCloneJob(deps, project, connection);
    const before = s.bus.published.length;
    await runCloneJob(deps, project, connection);
    expect(s.store.state(project.id)).toEqual({ outcome: "succeeded" });
    expect(s.bus.published.length).toBe(before);
  });

  test("unauthorized removes the project before finishing", async () => {
    const s = cloneSetup();
    const r = removable();
    const removedAtFinish: number[] = [];
    s.store.watch(project.id, () => {
      if (typeof s.store.state(project.id)?.outcome === "object") {
        removedAtFinish.push(r.removed.length);
      }
    });
    await runCloneJob(
      { ...s, tokens: tokens(ok("wrong-token")), projects: r.projects },
      project,
      connection,
    );
    expect(s.store.state(project.id)).toEqual({ outcome: { failed: "unauthorized" } });
    expect(r.removed).toEqual([project.id]);
    expect(removedAtFinish).toEqual([1]);
  });

  test("token failure removes the project", async () => {
    const s = cloneSetup();
    const r = removable();
    await runCloneJob(
      { ...s, tokens: tokens(unauthorized), projects: r.projects },
      project,
      connection,
    );
    expect(s.store.state(project.id)).toEqual({ outcome: { failed: "unauthorized" } });
    expect(r.removed).toEqual([project.id]);
    expect((await s.git.status(CLONE_DIR)).ok).toBe(false);
  });

  test("cancel during a paused clone ends cancelled, removed, no directory", async () => {
    const s = cloneSetup(pausedGit);
    const r = removable();
    const job = runCloneJob({ ...s, tokens: tokens(), projects: r.projects }, project, connection);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(s.store.state(project.id)).toEqual({ outcome: "running" });
    s.store.cancel(project.id);
    await job;
    expect(s.store.state(project.id)).toEqual({ outcome: "cancelled" });
    expect(r.removed).toEqual([project.id]);
    expect((await s.git.status(CLONE_DIR)).ok).toBe(false);
  });

  test("Removal failure is logged and the clone outcome stands", async () => {
    const s = cloneSetup();
    const r = removable({ throws: true });
    await runCloneJob(
      { ...s, tokens: tokens(unauthorized), projects: r.projects },
      project,
      connection,
    );
    expect(s.store.state(project.id)).toEqual({ outcome: { failed: "unauthorized" } });
    expect(s.records.filter((x) => x.level === "error")).toHaveLength(1);
  });
});

describe("subscribeCloneProgress", () => {
  test("updates the store for its project only", async () => {
    const s = cloneSetup();
    subscribeCloneProgress(s.bus, s.store);
    s.store.begin(project.id, new Promise(() => {}));
    const event = (projectId: typeof project.id, percent: number) => ({
      id: "e" as never,
      type: "project.clone-progress" as const,
      occurredAt: new Date(0),
      projectId,
      payload: {
        repo: { host: "github.com", owner: "acme", name: "api" },
        phase: "receiving" as const,
        percent,
      },
    });
    await s.bus.publish([event(project.id, 30)]);
    expect(s.store.state(project.id)).toEqual({
      outcome: "running",
      phase: "receiving",
      percent: 30,
    });
    await s.bus.publish([event("project-other" as never, 80)]);
    expect(s.store.state(project.id)?.percent).toBe(30);
  });
});

describe("CloneJobs", () => {
  test("start runs the job; reset aborts, awaits and clears", async () => {
    const s = cloneSetup(pausedGit);
    const r = removable();
    const jobs = createCloneJobs({
      tokens: tokens(),
      workspace: s.workspace,
      projects: r.projects,
      logger: s.logger,
    });
    let changes = 0;
    jobs.watch(project.id, () => changes++);
    jobs.start(project, connection);
    expect(jobs.state(project.id)).toEqual({ outcome: "running" });
    await jobs.reset();
    expect(jobs.state(project.id)).toBeUndefined();
    expect(r.removed).toEqual([project.id]);
    expect(changes).toBeGreaterThan(0);
  });

  test("cancel through the facade", async () => {
    const s = cloneSetup(pausedGit);
    const r = removable();
    const jobs = createCloneJobs({
      tokens: tokens(),
      workspace: s.workspace,
      projects: r.projects,
      logger: s.logger,
    });
    jobs.start(project, connection);
    jobs.cancel(project.id);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(jobs.state(project.id)).toEqual({ outcome: "cancelled" });
  });

  test("a clonePath that does not end in owner/name fails invalid-name and removes the project", async () => {
    const s = cloneSetup();
    const r = removable();
    const odd = { ...project, clonePath: "/somewhere/else" };
    await runCloneJob({ ...s, tokens: tokens(), projects: r.projects }, odd, connection);
    expect(s.store.state(project.id)).toEqual({ outcome: { failed: "invalid-name" } });
    expect(r.removed).toEqual([project.id]);
  });
});
