import { describe, expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import type { ForgeItemAnswer, ForgeItemLookup, LoadMode } from "@livespec/forge-items";
import { formatReference, type ForgeItemRef } from "@livespec/references";
import type { Resolution } from "@livespec/references/server";
import {
  createReferencesService,
  UNKNOWN_PROJECT,
} from "../../../apps/web/src/lib/features/references/server/references.service.ts";

const repo = { host: "github.com", owner: "o", name: "r" };
const known = new Set(["p1", "p2"]);

const copy = (kind: ForgeItemRef["kind"], number: number, title: string) => ({
  kind,
  number,
  title,
  body: "",
  state: "open" as const,
  version: 1,
  readAt: new Date(0),
});

function answer({ kind, number }: ForgeItemRef): ForgeItemLookup {
  if (number === 30 && kind === "pull-request") {
    return { status: "known", item: copy(kind, number, "Add header"), due: false };
  }
  if (number === 30) return { status: "missing", due: false };
  return { status: "unread", due: true };
}

function setup() {
  const calls = {
    resolveMany: [] as { project: string; count: number }[],
    gets: 0,
    lookups: [] as { project: string; numbers: number[] }[],
    loads: [] as { project: string; numbers: number[]; mode: LoadMode; waitMs?: number }[],
  };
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
    forgeItems: {
      lookup: async (project, items) => {
        calls.lookups.push({ project, numbers: items.map((i) => i.number) });
        return items.map(answer);
      },
      load: async (project, items, mode, waitMs): Promise<readonly ForgeItemAnswer[]> => {
        calls.loads.push({
          project,
          numbers: items.map((i) => i.number),
          mode,
          ...(waitMs === undefined ? {} : { waitMs }),
        });
        return items.map(answer);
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

const arg = (projectId: string, kind: "issue" | "pull-request", number: number) => ({
  projectId,
  kind,
  number,
});

describe("resolveForgeItems", () => {
  test("Resolving reads no forge", async () => {
    const { service, calls } = setup();
    const views = await service.resolveForgeItems([
      arg("p1", "pull-request", 30),
      arg("p2", "issue", 5),
      arg("p1", "issue", 99),
    ]);
    expect(calls.lookups).toEqual([
      { project: "p1", numbers: [30, 99] },
      { project: "p2", numbers: [5] },
    ]);
    expect(calls.loads).toEqual([]);
    expect(views).toEqual([
      {
        status: "known",
        number: 30,
        kind: "pull-request",
        title: "Add header",
        state: "open",
        url: "https://github.com/o/r/pull/30",
        due: false,
      },
      {
        status: "unread",
        number: 5,
        kind: "issue",
        url: "https://github.com/o/r/issues/5",
        due: true,
      },
      {
        status: "unread",
        number: 99,
        kind: "issue",
        url: "https://github.com/o/r/issues/99",
        due: true,
      },
    ]);
  });
  test("an issue and a pull request with the same number", async () => {
    const views = await setup().service.resolveForgeItems([
      arg("p1", "issue", 30),
      arg("p1", "pull-request", 30),
    ]);
    expect(views).toMatchObject([
      { status: "missing", kind: "issue", url: "https://github.com/o/r/issues/30" },
      { status: "known", kind: "pull-request", title: "Add header" },
    ]);
  });
  test("an unknown project", async () => {
    const { service, calls } = setup();
    expect(await service.resolveForgeItems([arg("nope", "issue", 1)])).toBe(UNKNOWN_PROJECT);
    expect(calls.lookups).toEqual([]);
  });
});

describe("refresh", () => {
  const items = [{ kind: "issue" as const, number: 12 }];
  test("Slow forge does not hold the page: an unforced refresh waits at most 2 s", async () => {
    const { service, calls } = setup();
    expect(await service.refresh("p1", items, false)).toBeUndefined();
    expect(calls.loads).toEqual([{ project: "p1", numbers: [12], mode: "if-old", waitMs: 2000 }]);
  });
  test("a forced refresh reads now", async () => {
    const { service, calls } = setup();
    await service.refresh("p1", items, true);
    expect(calls.loads).toEqual([{ project: "p1", numbers: [12], mode: "now", waitMs: 2000 }]);
  });
  test("Unknown project of a refresh", async () => {
    const { service, calls } = setup();
    expect(await service.refresh("nope", items, false)).toBe(UNKNOWN_PROJECT);
    expect(calls.loads).toEqual([]);
  });
});

describe("project read errors", () => {
  test("a non-missing project error propagates instead of reading as unknown", async () => {
    const service = createReferencesService({
      search: { resolveMany: async () => [] },
      projects: {
        get: async () => err(domainError("unavailable", "db down") as never),
      },
      forgeItems: { lookup: async () => [], load: async () => [] },
    });
    await expect(service.resolveRefs([ref("p1", "a")])).rejects.toThrow("unavailable");
    await expect(
      service.resolveForgeItems([{ projectId: "p1", kind: "issue", number: 1 }]),
    ).rejects.toThrow("unavailable");
  });
});
