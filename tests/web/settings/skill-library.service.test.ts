import { expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import type { SkillRecord, SkillVersion } from "@livespec/skills";
import {
  importSkillSource,
  skillLibraryView,
  updateSkillSource,
  type SkillLibraryReads,
} from "../../../apps/web/src/lib/features/settings/server/skill-library.service.ts";

const version = (name: string, n: number): SkillVersion => ({
  name,
  version: n,
  contentHash: `h${n}`,
  revision: "r",
  fetchedAt: new Date(0),
});
const skill = (name: string): SkillRecord => ({
  name,
  description: "d",
  kind: "shared",
  sourceId: 1,
  latestVersion: 2,
  orphaned: false,
});

function spyReads(count: number) {
  const calls: string[] = [];
  const names = Array.from({ length: count }, (_, i) => `skill-${i}`);
  const reads: SkillLibraryReads = {
    listSources: async () => {
      calls.push("listSources");
      return [];
    },
    listSkills: async () => {
      calls.push("listSkills");
      return names.map(skill);
    },
    listAllVersions: async () => {
      calls.push("listAllVersions");
      return new Map(names.map((n) => [n, [version(n, 1), version(n, 2)]]));
    },
  };
  return { reads, calls };
}

test.each([1, 20])("skillLibraryView makes three calls for %d skills", async (count) => {
  const { reads, calls } = spyReads(count);
  const view = await skillLibraryView(reads);
  expect(calls.toSorted()).toEqual(["listAllVersions", "listSkills", "listSources"]);
  expect(view.skills).toHaveLength(count);
  expect(view.skills[0]?.versions.map((v) => v.version)).toEqual([2, 1]);
});

test("a skill with no versions row gets an empty list", async () => {
  const view = await skillLibraryView({
    listSources: async () => [],
    listSkills: async () => [skill("a")],
    listAllVersions: async () => new Map(),
  });
  expect(view.skills[0]?.versions).toEqual([]);
});

test("a folder outside the roots is refused on path", async () => {
  const result = await importSkillSource(
    {
      importSource: async () =>
        err(domainError("invalid-source", "x", { reason: "outside-roots" })),
    },
    { kind: "folder", path: "/etc" },
  );
  expect(result).toEqual(
    err([{ path: ["path"], message: "The folder must be inside your home folder." }]),
  );
});

test("update failure maps to a message; success passes the result", async () => {
  const refusedResult = await updateSkillSource(
    { updateSource: async () => err(domainError("source-not-found", "x")) },
    9,
  );
  expect(refusedResult.ok).toBe(false);
  const update = {
    status: "already-up-to-date",
    added: [],
    updated: [],
    unchanged: [],
    orphaned: [],
    restored: [],
  } as const;
  expect(await updateSkillSource({ updateSource: async () => ok(update) }, 1)).toEqual(ok(update));
});
