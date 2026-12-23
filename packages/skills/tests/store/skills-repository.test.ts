import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import type { DeliveryRecord } from "../../src/domain/values.ts";
import { must } from "../testing/files.ts";
import { skillsMigrations } from "../../src/store/migrations.ts";
import type { SkillsTables } from "../../src/store/schema.ts";
import { skillsRepository } from "../../src/store/skills-repository.ts";

type Db = OutboxTables & SkillsTables;
const AT = new Date("2026-12-11T10:00:00.000Z");
const GIT = { kind: "git", url: "https://example.com/r.git", ref: "main" } as const;

describe("skills repository", () => {
  let store: TestStore<Db>;
  let repo: ReturnType<typeof skillsRepository>;
  beforeEach(async () => {
    store = await createTestStore<Db>({ modules: [skillsMigrations] });
    repo = skillsRepository(store.db);
  });
  afterEach(() => store.dispose());

  const seedSkill = async (name: string) => {
    const id = await repo.insertSource(GIT, "r1", AT);
    await repo.insertSkill({
      name,
      description: "d",
      kind: "shared",
      sourceId: id,
      latestVersion: 0,
      orphaned: false,
    });
    return id;
  };

  test("source round trip", async () => {
    const id = await repo.insertSource(GIT, "r1", AT);
    expect(await repo.findSource(id)).toEqual({ id, spec: GIT, revision: "r1", fetchedAt: AT });
    await repo.setSourceRevision(id, "r2", new Date(AT.getTime() + 1000));
    expect((await repo.listSources())[0]?.revision).toBe("r2");
  });

  test("version numbers run 1 then 2 and latestVersions follows", async () => {
    await seedSkill("a");
    expect(await repo.addVersion("a", { contentHash: "h1", revision: "r", at: AT })).toBe(1);
    expect(await repo.addVersion("a", { contentHash: "h2", revision: "r", at: AT })).toBe(2);
    expect((await repo.listVersions("a")).map((v) => v.version)).toEqual([1, 2]);
    expect(await repo.latestVersions()).toEqual([{ name: "a", version: 2, contentHash: "h2" }]);
    expect((await repo.findSkill("a"))?.latestVersion).toBe(2);
  });

  test("Versions of every skill come from one query, newest last per skill", async () => {
    await seedSkill("a");
    await repo.insertSkill({
      name: "b",
      description: "d",
      kind: "shared",
      sourceId: 1,
      latestVersion: 0,
      orphaned: false,
    });
    await repo.addVersion("a", { contentHash: "h1", revision: "r", at: AT });
    await repo.addVersion("a", { contentHash: "h2", revision: "r", at: AT });
    await repo.addVersion("b", { contentHash: "h3", revision: "r", at: AT });
    const all = await repo.allVersions();
    expect([...all.entries()].map(([name, vs]) => [name, vs.map((v) => v.version)])).toEqual([
      ["a", [1, 2]],
      ["b", [1]],
    ]);
  });

  test("allVersions of an empty library is an empty map", async () => {
    expect((await repo.allVersions()).size).toBe(0);
  });

  test("allVersions reads in a single query", async () => {
    await seedSkill("a");
    await repo.addVersion("a", { contentHash: "h1", revision: "r", at: AT });
    let queries = 0;
    const counting = store.db.withPlugin({
      transformQuery: (args) => {
        queries += 1;
        return args.node;
      },
      transformResult: async (args) => args.result,
    });
    await skillsRepository(counting).allVersions();
    expect(queries).toBe(1);
  });

  test("orphaned flag and skills of a source", async () => {
    const id = await seedSkill("a");
    await repo.setOrphaned("a", true);
    expect((await repo.listSkillsOfSource(id)).map((s) => s.orphaned)).toEqual([true]);
  });

  test("putFiles twice stores one row per path and bytes round trip", async () => {
    const files = [
      { path: "SKILL.md", bytes: new Uint8Array([0, 1, 255]) },
      { path: "a/b.txt", bytes: new Uint8Array([7]) },
    ];
    await repo.putFiles("h", files);
    await repo.putFiles("h", files);
    const back = await repo.readFiles("h");
    expect(back).toEqual([
      { path: "SKILL.md", bytes: new Uint8Array([0, 1, 255]) },
      { path: "a/b.txt", bytes: new Uint8Array([7]) },
    ]);
    expect(back[0]?.bytes.constructor).toBe(Uint8Array);
  });

  test("settings: none gives [], put replaces, delete removes", async () => {
    const p = idOf("project", "project_1");
    expect(await repo.settings(p)).toEqual([]);
    await repo.putSetting(p, {
      name: "a",
      enabled: true,
      roles: ["implementer"],
      phaseKinds: null,
    });
    await repo.putSetting(p, { name: "a", enabled: false, roles: null, phaseKinds: null });
    expect(await repo.settings(p)).toEqual([
      { name: "a", enabled: false, roles: null, phaseKinds: null },
    ]);
    await repo.deleteSetting(p, "a");
    expect(await repo.settings(p)).toEqual([]);
  });

  test("delivery record round trip keeps item order and warnings", async () => {
    const record: DeliveryRecord = {
      sessionId: idOf("session", "session_1"),
      projectId: idOf("project", "project_1"),
      agentId: idOf("agent", "agent_1"),
      role: "implementer",
      phaseKind: null,
      packVersionId: null,
      method: "project-dir",
      worktreeDir: "/wt",
      createdAt: AT,
      items: [
        {
          position: 1,
          name: "b",
          kind: "shared",
          version: 1,
          contentHash: "h",
          path: null,
          outcome: "not-delivered",
          reason: "path-exists",
        },
        {
          position: 0,
          name: "a",
          kind: "workflow",
          version: null,
          contentHash: "g",
          path: "/p",
          outcome: "delivered",
          reason: null,
        },
      ],
      warnings: [
        { code: "path-exists", skill: "b", path: ".claude/skills/b" },
        { code: "skill-collision", skill: "a" },
      ],
    };
    expect(await repo.findDelivery(record.sessionId)).toBeUndefined();
    await repo.insertDelivery(record);
    const got = await repo.findDelivery(record.sessionId);
    expect(got?.items.map((i) => i.position)).toEqual([0, 1]);
    expect(got?.warnings).toEqual(record.warnings);
    expect(got).toEqual({ ...record, items: [must(record.items[1]), must(record.items[0])] });
  });

  test("a corrupt delivery enum column throws naming the delivery", async () => {
    const sessionId = idOf("session", "session_bad");
    await repo.insertDelivery({
      sessionId,
      projectId: idOf("project", "project_1"),
      agentId: idOf("agent", "agent_1"),
      role: "implementer",
      phaseKind: null,
      packVersionId: null,
      method: "project-dir",
      worktreeDir: "/wt",
      createdAt: AT,
      items: [],
      warnings: [],
    });
    await sql`update skill_deliveries set role = 'wizard' where session_id = ${sessionId}`.execute(
      store.db,
    );
    await expect(repo.findDelivery(sessionId)).rejects.toThrow(
      "corrupt delivery session_bad: unknown role wizard",
    );
  });

  test("a corrupt stored agent id throws naming the delivery", async () => {
    const sessionId = idOf("session", "session_bad");
    await repo.insertDelivery({
      sessionId,
      projectId: idOf("project", "project_1"),
      agentId: idOf("agent", "agent_1"),
      role: "implementer",
      phaseKind: null,
      packVersionId: null,
      method: "project-dir",
      worktreeDir: "/wt",
      createdAt: AT,
      items: [],
      warnings: [],
    });
    await sql`update skill_deliveries set agent_id = 'bad id' where session_id = ${sessionId}`.execute(
      store.db,
    );
    await expect(repo.findDelivery(sessionId)).rejects.toThrow(
      "corrupt delivery session_bad: invalid agent id",
    );
  });

  test("a corrupt setting role throws naming the setting", async () => {
    const p = idOf("project", "project_1");
    await repo.putSetting(p, {
      name: "a",
      enabled: true,
      roles: ["implementer"],
      phaseKinds: null,
    });
    await sql`update project_skill_settings set roles = '["wizard"]'`.execute(store.db);
    await expect(repo.settings(p)).rejects.toThrow("corrupt setting project_1/a roles");
  });

  test("a corrupt spec throws and names the source id", async () => {
    const id = await repo.insertSource(GIT, "r1", AT);
    await sql`update skill_sources set spec = '{nope' where id = ${id}`.execute(store.db);
    await expect(repo.findSource(id)).rejects.toThrow(`source ${id}`);
  });

  test("a spec of valid JSON but the wrong shape throws and names the source id", async () => {
    const id = await repo.insertSource(GIT, "r1", AT);
    await sql`update skill_sources set spec = '{"kind":"git","url":1}' where id = ${id}`.execute(
      store.db,
    );
    await expect(repo.findSource(id)).rejects.toThrow(`corrupt source ${id}: url:`);
  });
});
