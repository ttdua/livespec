import { describe, expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import { InMemoryForge, ManualClock } from "@livespec/contracts/fakes";
import { formatReference } from "@livespec/references";
import type { Resolution } from "@livespec/references/server";
import {
  createReferencesService,
  UNKNOWN_PROJECT,
} from "../../../apps/web/src/lib/features/references/server/references.service.ts";

const repo = { host: "github.com", owner: "o", name: "r" };
const known = new Set(["p1", "p2"]);

function setup(opts: { forgeDown?: boolean } = {}) {
  const forge = new InMemoryForge({ marker: "m", clock: new ManualClock(new Date(0)) });
  forge.addRepository({ repo, defaultBranch: "main", private: false });
  forge.seedItem(repo, { number: 30, kind: "pull-request", title: "Add header", state: "open" });
  forge.seedItem(repo, { number: 7, kind: "issue", title: "Old bug", state: "closed" });
  const calls = { resolveMany: [] as { project: string; count: number }[], gets: 0, forgeFor: 0 };
  const service = createReferencesService({
    search: {
      resolveMany: async (project, refs) => {
        calls.resolveMany.push({ project, count: refs.length });
        return refs.map((r): Resolution =>
          r.id === "gone"
            ? { status: "missing", referencedVersion: r.version }
            : {
                status: "current",
                referencedVersion: r.version,
                item: {
                  kind: r.kind,
                  id: r.id,
                  version: r.version,
                  title: `t-${r.id}`,
                  path: "",
                  text: "",
                  state: "build",
                  open: true,
                  updatedAt: new Date(0),
                },
              },
        );
      },
    },
    projects: {
      get: async (id) => {
        calls.gets += 1;
        if (!known.has(id)) return err(domainError("project-not-found", "no"));
        return ok({ id, repo: { ...repo, forge: "github" } } as never);
      },
    },
    forge: {
      forProject: async () => {
        calls.forgeFor += 1;
        return opts.forgeDown === true
          ? err(domainError("unavailable", "down"))
          : ok({ forge, repo });
      },
    },
  });
  return { service, calls };
}

const ref = (project: string, id: string) => ({
  projectId: project,
  ref: formatReference({ kind: "change", id, version: 2 }),
});

describe("resolveRefs", () => {
  test("one resolveMany per project, input order kept", async () => {
    const { service, calls } = setup();
    const views = await service.resolveRefs([
      ref("p1", "a"),
      ref("p2", "b"),
      ref("p1", "gone"),
      ref("p1", "c"),
    ]);
    expect(calls.resolveMany).toEqual([
      { project: "p1", count: 3 },
      { project: "p2", count: 1 },
    ]);
    expect(views).toMatchObject([
      { status: "current", title: "t-a", version: 2 },
      { status: "current", title: "t-b" },
      { status: "missing", referencedVersion: 2 },
      { status: "current", title: "t-c" },
    ]);
  });
  test("an unparseable reference is missing without a call", async () => {
    const { service, calls } = setup();
    const views = await service.resolveRefs([{ projectId: "p1", ref: "junk" }]);
    expect(views).toMatchObject([{ status: "missing" }]);
    expect(calls.resolveMany).toEqual([]);
  });
  test("an unknown project", async () => {
    expect(await setup().service.resolveRefs([ref("nope", "a")])).toBe(UNKNOWN_PROJECT);
  });
});

describe("resolveForgeItems", () => {
  const arg = (projectId: string, kind: "issue" | "pull-request", number: number) => ({
    projectId,
    kind,
    number,
  });
  test("one project read and one list per project", async () => {
    const { service, calls } = setup();
    const views = await service.resolveForgeItems([
      arg("p1", "pull-request", 30),
      arg("p1", "issue", 7),
      arg("p1", "issue", 99),
    ]);
    expect(calls.gets).toBe(1);
    expect(calls.forgeFor).toBe(1);
    expect(views).toMatchObject([
      { status: "open", title: "Add header", url: "https://github.com/o/r/pull/30" },
      { status: "not-open", url: "https://github.com/o/r/issues/7" },
      { status: "not-open", url: "https://github.com/o/r/issues/99" },
    ]);
  });
  test("unavailable forge keeps stored labels", async () => {
    const { service } = setup({ forgeDown: true });
    const views = await service.resolveForgeItems([arg("p1", "issue", 12)]);
    expect(views).toEqual([
      { status: "unavailable", number: 12, kind: "issue", url: "https://github.com/o/r/issues/12" },
    ]);
  });
  test("an unknown project", async () => {
    expect(await setup().service.resolveForgeItems([arg("nope", "issue", 1)])).toBe(
      UNKNOWN_PROJECT,
    );
  });
});

describe("project read errors", () => {
  test("a non-missing project error propagates instead of reading as unknown", async () => {
    const service = createReferencesService({
      search: { resolveMany: async () => [] },
      projects: {
        get: async () => err(domainError("unavailable", "db down") as never),
      },
      forge: { forProject: async () => err(domainError("unavailable", "down")) },
    });
    await expect(service.resolveRefs([ref("p1", "a")])).rejects.toThrow("unavailable");
    await expect(
      service.resolveForgeItems([{ projectId: "p1", kind: "issue", number: 1 }]),
    ).rejects.toThrow("unavailable");
  });
});
