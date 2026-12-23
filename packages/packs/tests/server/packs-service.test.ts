import { describe, expect, test } from "bun:test";
import { idOf, isRecord, ok } from "@livespec/contracts";
import { file, skillMd } from "@livespec/skills/testing";
import type { SourceSpec } from "@livespec/skills";
import { bundledAgentSkills } from "../../src/bundled/agent-skills.ts";
import { packOf, versionOf } from "../testing/repository-contract.ts";
import { createPacksService } from "../../src/server/packs-service.ts";
import type { PackRepository, PackSource } from "../../src/server/ports.ts";
import { setupPacks } from "./test-support.ts";

const gitSpec: SourceSpec = { kind: "git", url: "https://example.test/p.git", ref: "main" };

const manifest = (referenced: string[], name = "p") => `name: ${name}
phases:
  - id: build
    kind: build
    gate: self
    checks: []
    skills:
      main:
        required: [${referenced.join(", ")}]
        optional: []
    subagents: []
    fragments: {}
loops: {}
limits: {}
`;

const snapshot = (
  referenced: string[],
  skills: string[],
  revision: string | null = "r1",
  body = "",
) => ({
  revision,
  files: [
    file("manifest.yaml", manifest(referenced) + body),
    ...skills.map((n) => file(`skills/${n}/SKILL.md`, skillMd(n))),
  ],
});
const src = (...a: Parameters<typeof snapshot>): PackSource => ({
  source: gitSpec,
  snapshot: snapshot(...a),
});

async function installed() {
  const t = setupPacks();
  const r = await t.service.install(src(["a"], ["a", "b"]));
  if (!r.ok) throw new Error("setup");
  return t;
}

describe("install", () => {
  test("first install creates version 1", async () => {
    const t = setupPacks();
    const r = await t.service.install(src(["a"], ["a"]));
    expect(r.ok && [r.value.created, r.value.version.number, r.value.pack.id]).toEqual([
      true,
      1,
      "p",
    ]);
  });

  test("identical reinstall adds nothing, whatever the source revision", async () => {
    const t = await installed();
    const r = await t.service.install(src(["a"], ["a", "b"], "r2"));
    expect(r.ok && [r.value.created, r.value.version.number]).toEqual([false, 1]);
    expect(await t.repo.versions("p")).toHaveLength(1);
  });

  test("changed content creates version 2 and leaves version 1", async () => {
    const t = await installed();
    const v1 = await t.repo.versions("p");
    const r = await t.service.install(src(["a", "b"], ["a", "b"]));
    expect(r.ok && [r.value.created, r.value.version.number]).toEqual([true, 2]);
    expect((await t.repo.versions("p"))[0]).toEqual(v1[0]);
  });

  test("reverting to older content creates the next version", async () => {
    const t = await installed();
    await t.service.install(src(["a", "b"], ["a", "b"]));
    const r = await t.service.install(src(["a"], ["a", "b"]));
    expect(r.ok && [r.value.created, r.value.version.number]).toEqual([true, 3]);
  });

  test("null revision is stored as the content hash", async () => {
    const t = setupPacks();
    const r = await t.service.install(src(["a"], ["a"], null));
    expect(r.ok && r.value.version.sourceRevision).toBe(r.ok ? r.value.version.contentHash : "");
  });

  test("install refuses a different source", async () => {
    const t = await installed();
    const other: SourceSpec = { kind: "git", url: "https://example.test/p.git", ref: "dev" };
    const r = await t.service.install({ source: other, snapshot: snapshot(["a"], ["a"]) });
    expect(!r.ok && r.error.code).toBe("source-mismatch");
    expect(!r.ok && r.error.details).toEqual({ packId: "p", recorded: gitSpec, given: other });
    expect(await t.repo.versions("p")).toHaveLength(1);
  });

  test("bundled name is not taken over by a git source", async () => {
    const t = setupPacks();
    const b = await t.service.install(await bundledAgentSkills());
    if (!b.ok) throw new Error("setup");
    const before = await t.repo.versions("agent-skills");
    const r = await t.service.install({
      source: gitSpec,
      snapshot: {
        revision: "r1",
        files: [
          file("manifest.yaml", manifest(["a"], "agent-skills")),
          file("skills/a/SKILL.md", skillMd("a")),
        ],
      },
    });
    expect(!r.ok && r.error.code).toBe("source-mismatch");
    expect(await t.repo.versions("agent-skills")).toEqual(before);
  });

  test("same source reinstall with changed content creates version 2", async () => {
    const t = await installed();
    const r = await t.service.install(src(["a", "b"], ["a", "b"]));
    expect(r.ok && r.value.version.number).toBe(2);
  });

  test("a mismatch is logged without the source url", async () => {
    const t = await installed();
    const other: SourceSpec = { kind: "git", url: "https://user:secret@evil.test/p.git", ref: "x" };
    await t.service.install({ source: other, snapshot: snapshot(["a"], ["a", "b"]) });
    expect(t.logger.logs).toHaveLength(1);
    expect(JSON.stringify(t.logger.logs)).not.toContain("evil.test");
    expect(JSON.stringify(t.logger.logs)).not.toContain("secret");
  });

  test("invalid manifest is refused, nothing stored", async () => {
    const t = setupPacks();
    const r = await t.service.install(src(["x"], ["a"]));
    expect(!r.ok && r.error.code).toBe("invalid-manifest");
    expect(await t.repo.list()).toEqual([]);
  });
});

describe("update", () => {
  test("keeping referenced skills stores a new version", async () => {
    const t = await installed();
    t.fetcher.set(gitSpec, ok(snapshot(["a"], ["a", "b", "c"], "r2")));
    const r = await t.service.update("p");
    expect(r.ok && [r.value.created, r.value.version.number]).toEqual([true, 2]);
  });

  test("dropping a referenced skill is a breaking update, nothing stored", async () => {
    const t = await installed();
    t.fetcher.set(gitSpec, ok(snapshot(["b"], ["b"], "r2")));
    const r = await t.service.update("p");
    expect(!r.ok && r.error.code).toBe("breaking-update");
    expect(!r.ok && r.error.details?.missing).toEqual(["a"]);
    expect(await t.repo.versions("p")).toHaveLength(1);
  });

  test("a manifest that still references a deleted skill is breaking, nothing stored", async () => {
    const t = await installed();
    t.fetcher.set(gitSpec, ok(snapshot(["a"], ["b"], "r2")));
    const r = await t.service.update("p");
    expect(!r.ok && r.error.code).toBe("breaking-update");
    expect(!r.ok && r.error.details?.missing).toEqual(["a"]);
    expect(await t.repo.versions("p")).toHaveLength(1);
  });

  test("a snapshot without any skill reports the referenced skills as missing", async () => {
    const t = await installed();
    t.fetcher.set(gitSpec, ok(snapshot(["a"], [], "r2")));
    const r = await t.service.update("p");
    expect(!r.ok && r.error.code).toBe("breaking-update");
    expect(await t.repo.versions("p")).toHaveLength(1);
  });

  test("identical content is not a new version", async () => {
    const t = await installed();
    t.fetcher.set(gitSpec, ok(snapshot(["a"], ["a", "b"], "r2")));
    const r = await t.service.update("p");
    expect(r.ok && [r.value.created, r.value.version.number]).toEqual([false, 1]);
    expect(await t.repo.versions("p")).toHaveLength(1);
  });

  test("dropping an unreferenced skill is allowed", async () => {
    const t = await installed();
    t.fetcher.set(gitSpec, ok(snapshot(["a"], ["a"], "r2")));
    const r = await t.service.update("p");
    expect(r.ok && r.value.version.number).toBe(2);
  });

  test("unknown pack", async () => {
    const r = await setupPacks().service.update("nope");
    expect(!r.ok && r.error.code).toBe("pack-not-installed");
  });

  test("fetch failure is source-unavailable and logged without secrets", async () => {
    const t = await installed(); // fetcher has nothing configured → fails
    const r = await t.service.update("p");
    expect(!r.ok && r.error.code).toBe("source-unavailable");
    expect(t.logger.logs).toHaveLength(1);
    expect(JSON.stringify(t.logger.logs)).not.toContain("example.test");
  });

  test("an invalid fetched manifest is refused", async () => {
    const t = await installed();
    t.fetcher.set(gitSpec, ok(snapshot(["zzz"], ["a"], "r2")));
    const r = await t.service.update("p");
    expect(!r.ok && r.error.code).toBe("invalid-manifest");
  });

  test("a bundled pack is source-unavailable", async () => {
    const t = setupPacks();
    await t.service.install({ source: { kind: "bundled" }, snapshot: snapshot(["a"], ["a"]) });
    const r = await t.service.update("p");
    expect(!r.ok && r.error.code).toBe("source-unavailable");
  });
});

describe("resolvePin", () => {
  const project = idOf("project", "p1");

  test("resolves the highest version", async () => {
    const t = setupPacks({ p1: "p" });
    await t.service.install(src(["a"], ["a"]));
    await t.service.install(src(["a"], ["a", "b"]));
    const r = await t.service.resolvePin(project);
    expect(r.ok && r.value).toEqual({ packId: "p", versionId: "p@2", number: 2 });
  });

  test("unknown project", async () => {
    const r = await setupPacks().service.resolvePin(project);
    expect(!r.ok && r.error.code).toBe("project-not-found");
  });

  test("uninstalled pack", async () => {
    const r = await setupPacks({ p1: "p" }).service.resolvePin(project);
    expect(!r.ok && r.error.code).toBe("pack-not-installed");
  });
});

describe("list", () => {
  test("packs, versions, current version and holders from every source", async () => {
    const t = setupPacks();
    const project = idOf("project", "p1");
    t.holders.add(project, { kind: "change", id: "c1", title: "T" });
    await t.service.install(src(["a"], ["a"]));
    await t.service.install(src(["a"], ["a", "b"]));
    const list = await t.service.list(project);
    expect(list.packs).toHaveLength(1);
    expect(list.packs[0]?.currentVersionId).toBe("p@2");
    expect(list.packs[0]?.versions.map((v) => v.number)).toEqual([1, 2]);
    expect(list.packs[0]?.versions[0]?.phases).toEqual([
      { id: "build", kind: "build", gate: "self" },
    ]);
    expect(list.holders).toEqual([{ kind: "change", id: "c1", title: "T" }]);
    expect((await t.service.list()).holders).toEqual([]);
  });
});

describe("tracing", () => {
  test("each command emits its span with the pack id", async () => {
    const t = setupPacks({ p1: "p" });
    await t.service.install(src(["a"], ["a"]));
    await t.service.update("p");
    await t.service.resolvePin(idOf("project", "p1"));
    await t.service.list();
    expect(t.tracer.spans.map((s) => s.name)).toEqual([
      "packs.install",
      "packs.update",
      "packs.resolve",
      "packs.list",
    ]);
    expect(t.tracer.spans.slice(0, 3).map((s) => s.attributes["pack.id"])).toEqual(["p", "p", "p"]);
  });
});

describe("update rename", () => {
  test("an upstream rename is refused as invalid-manifest, nothing stored", async () => {
    const t = await installed();
    t.fetcher.set(
      gitSpec,
      ok({
        revision: "r2",
        files: [
          file("manifest.yaml", manifest(["a"], "renamed")),
          file("skills/a/SKILL.md", skillMd("a")),
        ],
      }),
    );
    const r = await t.service.update("p");
    expect(!r.ok && r.error.code).toBe("invalid-manifest");
    const details = !r.ok ? r.error.details : undefined;
    const issues: readonly { path?: unknown; message?: unknown }[] =
      isRecord(details) && Array.isArray(details.issues) ? details.issues : [];
    expect(issues[0]?.path).toBe("name");
    expect(issues[0]?.message).toContain("renamed");
    expect(issues[0]?.message).toContain('"p"');
    expect(await t.repo.versions("p")).toHaveLength(1);
    expect(await t.repo.findPack("renamed")).toBeUndefined();
  });
});

describe("failure logging", () => {
  const secretSpec: SourceSpec = {
    kind: "git",
    url: "https://user:s3cr3t-token@example.test/p.git",
    ref: "main",
  };

  test("install failure is logged without the source", async () => {
    const t = setupPacks();
    const r = await t.service.install({ source: secretSpec, snapshot: snapshot(["x"], ["a"]) });
    expect(!r.ok && r.error.code).toBe("invalid-manifest");
    expect(t.logger.logs).toHaveLength(1);
    expect(t.logger.logs[0]?.fields).toMatchObject({ code: "invalid-manifest" });
    expect(JSON.stringify(t.logger.logs)).not.toContain("s3cr3t");
  });

  test("resolvePin failures are logged with the code", async () => {
    const project = idOf("project", "p1");
    const a = setupPacks();
    await a.service.resolvePin(project);
    expect(a.logger.logs[0]?.fields).toMatchObject({ code: "project-not-found" });
    const b = setupPacks({ p1: "p" });
    await b.service.resolvePin(project);
    expect(b.logger.logs[0]?.fields).toMatchObject({ code: "pack-not-installed", projectId: "p1" });
  });

  test("an update failure holds no source credentials", async () => {
    const t = setupPacks();
    await t.service.install({ source: secretSpec, snapshot: snapshot(["a"], ["a"]) });
    await t.service.update("p");
    expect(t.logger.logs).toHaveLength(1);
    expect(JSON.stringify(t.logger.logs)).not.toContain("s3cr3t");
  });
});

describe("serialisation", () => {
  test("concurrent installs of the same new pack yield one version", async () => {
    const t = setupPacks();
    const [a, b] = await Promise.all([
      t.service.install(src(["a"], ["a"])),
      t.service.install(src(["a"], ["a"])),
    ]);
    expect([a.ok && a.value.created, b.ok && b.value.created]).toEqual([true, false]);
    expect(await t.repo.versions("p")).toHaveLength(1);
  });

  test("concurrent install and update do not duplicate a version", async () => {
    const t = await installed();
    t.fetcher.set(gitSpec, ok(snapshot(["a"], ["a", "b", "c"], "r2")));
    await Promise.all([t.service.update("p"), t.service.update("p")]);
    expect(await t.repo.versions("p")).toHaveLength(2);
  });
});

describe("Pinned flows read", () => {
  async function withVersions() {
    const t = setupPacks();
    await t.repo.insertPack(packOf("p1"));
    await t.repo.insertVersion(versionOf("v1", "p1", 1, "h1", ["define", "build"]));
    await t.repo.insertVersion(versionOf("v2", "p1", 2, "h2", ["define", "build", "review"]));
    await t.repo.insertVersion(versionOf("v3", "p1", 3, "h3", ["define"]));
    return t;
  }

  test("Pinned flows read / Flows of the given versions", async () => {
    const t = await withVersions();
    const flows = await t.service.flows(["v2", "v1", "v2"]);
    expect(flows).toHaveLength(2);
    expect(flows.find((f) => f.id === "v1")).toEqual({
      id: "v1",
      number: 1,
      phaseIds: ["define", "build"],
    });
    expect(flows.find((f) => f.id === "v2")).toEqual({
      id: "v2",
      number: 2,
      phaseIds: ["define", "build", "review"],
    });
  });

  test("Pinned flows read / Unknown version is absent", async () => {
    const t = await withVersions();
    expect((await t.service.flows(["v1", "nope"])).map((f) => f.id)).toEqual(["v1"]);
  });

  test("Pinned flows read / One query for any number of versions", async () => {
    const t = await withVersions();
    const calls = { flows: 0, other: 0 };
    const repo: PackRepository = {
      findPack: (id) => t.repo.findPack(id),
      list: async () => {
        calls.other += 1;
        return t.repo.list();
      },
      versions: async (id) => {
        calls.other += 1;
        return t.repo.versions(id);
      },
      version: async (id) => {
        calls.other += 1;
        return t.repo.version(id);
      },
      flows: async (ids) => {
        calls.flows += 1;
        return t.repo.flows(ids);
      },
      insertPack: (p) => t.repo.insertPack(p),
      insertVersion: (v) => t.repo.insertVersion(v),
    };
    const service = createPacksService({ ...t.deps, repo });
    await service.flows(["v1"]);
    expect(calls).toEqual({ flows: 1, other: 0 });
    await service.flows(Array.from({ length: 20 }, (_, i) => `v${i}`));
    expect(calls).toEqual({ flows: 2, other: 0 });
    expect(await service.flows([])).toEqual([]);
  });

  test("Traced pack commands / Pinned flows read is traced", async () => {
    const t = await withVersions();
    await t.service.flows(["v1", "v2"]);
    await t.service.flows(["v1", "v1"]);
    const spans = t.tracer.spans.filter((s) => s.name === "packs.flows");
    expect(spans.map((s) => s.attributes["pack.versions"])).toEqual([2, 1]);
  });
});
