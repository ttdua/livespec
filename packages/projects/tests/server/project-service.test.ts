import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import {
  domainError,
  err,
  idOf,
  isRecord,
  ok,
  type IdGenerator,
  type ProjectId,
} from "@livespec/contracts";
import { systemIdGenerator } from "@livespec/contracts/system";
import type { OrchestratorModelGuard, WorkflowPackGuard } from "../../src/server/guard.ts";
import { poolModelGuard } from "../fakes/model-guard.ts";
import { apiRepo, setupServices } from "./test-support.ts";

let current: Awaited<ReturnType<typeof setupServices>> | undefined;
const setup = async (options?: Parameters<typeof setupServices>[0]) =>
  (current = await setupServices(options));
afterEach(() => current?.dispose());

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};

describe("add", () => {
  test("adds a project with defaults and a clone path", async () => {
    const s = await setup();
    const p = must(await s.projects.add(apiRepo()));
    expect(p.clonePath).toBe("/home/u/ls_projects/acme/api");
    expect(p.settings.version).toBe(1);
    expect(p.settings.value.mode).toBe("standard");
    expect(must(await s.projects.history(p.id))).toHaveLength(1);
    expect(s.bus.published).toHaveLength(1);
    expect(s.bus.published[0]).toMatchObject({ type: "project.added", projectId: p.id });
  });

  test("refuses the same repository twice", async () => {
    const s = await setup();
    must(await s.projects.add(apiRepo()));
    const second = await s.projects.add(apiRepo());
    expect(!second.ok && second.error.code).toBe("project-exists");
    expect(s.bus.published).toHaveLength(1);
  });

  test("projects root change affects only later projects", async () => {
    const s = await setup();
    const first = must(await s.projects.add(apiRepo()));
    must(await s.appSettings.change(1, { projectsRoot: "/data/projects" }));
    const second = must(await s.projects.add(apiRepo("web")));
    expect(second.clonePath.startsWith("/data/projects/")).toBe(true);
    expect(must(await s.projects.get(first.id)).clonePath).toBe("/home/u/ls_projects/acme/api");
  });

  test("invalid add is refused and stores nothing", async () => {
    const s = await setup();
    const r = await s.projects.add({ ...apiRepo(), connection: "" });
    expect(!r.ok && r.error.code).toBe("invalid-settings");
    expect(s.bus.published).toHaveLength(0);
    expect(await s.projects.list()).toEqual([]);
  });

  test("without app settings add throws", async () => {
    const s = await setup({ ensure: false });
    await expect(s.projects.add(apiRepo())).rejects.toThrow("app settings missing");
  });
});

describe("remove", () => {
  test("removed project is gone", async () => {
    const s = await setup();
    const p = must(await s.projects.add(apiRepo()));
    const removed = must(await s.projects.remove(p.id));
    expect(removed.id).toBe(p.id);
    expect(await s.projects.list()).toEqual([]);
    const got = await s.projects.get(p.id);
    expect(!got.ok && got.error.code).toBe("project-not-found");
    const history = await s.projects.history(p.id);
    expect(!history.ok && history.error.code).toBe("project-not-found");
    expect(s.bus.published.at(-1)).toMatchObject({
      type: "project.removed",
      projectId: p.id,
      payload: { repo: { host: "github.com", owner: "acme", name: "api" } },
    });
    expect(s.bus.published.filter((e) => e.type === "project.removed")).toHaveLength(1);
  });

  test("repository can be added again after removal", async () => {
    const s = await setup();
    const first = must(await s.projects.add(apiRepo()));
    must(await s.projects.remove(first.id));
    const second = must(await s.projects.add(apiRepo()));
    expect(second.id).not.toBe(first.id);
  });

  test("unknown project is not found and publishes nothing", async () => {
    const s = await setup();
    const r = await s.projects.remove(idOf("project", "nope"));
    expect(!r.ok && r.error.code).toBe("project-not-found");
    expect(s.bus.published).toHaveLength(0);
  });

  test("removal is traced", async () => {
    const s = await setup();
    const p = must(await s.projects.add(apiRepo()));
    s.tracer.spans.length = 0;
    must(await s.projects.remove(p.id));
    expect(s.tracer.spans).toEqual([
      { name: "projects.remove", attributes: { "project.id": p.id } },
    ]);
  });

  test("removal leaves the clone folder alone", async () => {
    const s = await setup();
    const dir = await mkdtemp(join(tmpdir(), "livespec-remove-"));
    try {
      await writeFile(join(dir, "keep.txt"), "x");
      await s.appSettings.change(1, { projectsRoot: dir });
      const p = must(await s.projects.add(apiRepo()));
      must(await s.projects.remove(p.id));
      expect(await readFile(join(dir, "keep.txt"), "utf8")).toBe("x");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

const HOLDERS = [
  { kind: "change", id: "c1", title: "Rate limit" },
  { kind: "shaping", id: "s1" },
] as const;
const held = async () => {
  const s = await setup({ holders: async () => HOLDERS });
  return { s, p: must(await s.projects.add(apiRepo())) };
};

describe("remove of a held project", () => {
  test("a held project is not removed", async () => {
    const { s, p } = await held();
    const r = await s.projects.remove(p.id);
    if (r.ok) throw new Error("removed");
    expect(r.error.code).toBe("project-held");
    expect(r.error.message).toBe(
      "The project cannot be deleted while work is in progress: change Rate limit, shaping s1",
    );
    expect(r.error.details?.["holders"]).toEqual(HOLDERS);
    expect((await s.projects.list()).map((x) => x.id)).toEqual([p.id]);
    expect(must(await s.projects.history(p.id))).toHaveLength(1);
    expect(s.bus.published).toHaveLength(1);
  });

  test("a missing project with a holder is not found", async () => {
    const { s } = await held();
    const r = await s.projects.remove(idOf("project", "nope"));
    expect(!r.ok && r.error.code).toBe("project-not-found");
  });
});

describe("discard", () => {
  test("a held project is discarded", async () => {
    const { s, p } = await held();
    expect(must(await s.projects.discard(p.id)).id).toBe(p.id);
    expect(await s.projects.list()).toEqual([]);
    const history = await s.projects.history(p.id);
    expect(!history.ok && history.error.code).toBe("project-not-found");
    expect(s.bus.published.filter((e) => e.type === "project.removed")).toHaveLength(1);
  });

  test("discarding an unknown project publishes nothing", async () => {
    const s = await setup();
    const r = await s.projects.discard(idOf("project", "nope"));
    expect(!r.ok && r.error.code).toBe("project-not-found");
    expect(s.bus.published).toHaveLength(0);
  });

  test("discard is traced", async () => {
    const s = await setup();
    const p = must(await s.projects.add(apiRepo()));
    s.tracer.spans.length = 0;
    must(await s.projects.discard(p.id));
    expect(s.tracer.spans).toEqual([
      { name: "projects.discard", attributes: { "project.id": p.id } },
    ]);
  });
});

describe("changeSettings", () => {
  const added = async () => {
    const s = await setup();
    return { s, p: must(await s.projects.add(apiRepo())) };
  };

  test("mode change emits an event", async () => {
    const { s, p } = await added();
    const changed = must(await s.projects.changeSettings(p.id, 1, { mode: "premium" }));
    expect(changed.settings.version).toBe(2);
    expect(s.bus.published[1]).toMatchObject({
      type: "project.settings-changed",
      payload: { version: 2, changed: ["mode"] },
    });
  });

  test("only the event leaves the change", async () => {
    const { s, p } = await added();
    const seen: string[] = [];
    s.bus.subscribe("*", (e) => void seen.push(e.type));
    must(await s.projects.changeSettings(p.id, 1, { mode: "premium" }));
    expect(seen).toEqual(["project.settings-changed"]);
  });

  test("unchanged values store nothing", async () => {
    const { s, p } = await added();
    const same = must(await s.projects.changeSettings(p.id, 1, { mode: "standard" }));
    expect(same.settings.version).toBe(1);
    expect(must(await s.projects.history(p.id))).toHaveLength(1);
    expect(s.bus.published).toHaveLength(1);
  });

  test("Unsafe folders are refused and the stored settings stay", async () => {
    const s = await setup();
    const p = must(await s.projects.add(apiRepo()));
    const saved = must(await s.projects.changeSettings(p.id, 1, { writableFolders: ["gen"] }));
    const published = s.bus.published.length;
    const writableFolders = ["/etc", "../x", "a//b", ".Git/hooks", "ok", "ok"];
    const r = await s.projects.changeSettings(p.id, 2, { writableFolders });
    expect(!r.ok && r.error.code).toBe("invalid-settings");
    expect(must(await s.projects.get(p.id)).settings).toEqual(saved.settings);
    expect(s.bus.published).toHaveLength(published);
  });

  test("stale version is refused", async () => {
    const { s, p } = await added();
    must(await s.projects.changeSettings(p.id, 1, { mode: "premium" }));
    const stale = await s.projects.changeSettings(p.id, 1, { frontier: true });
    expect(!stale.ok && stale.error.code).toBe("settings-conflict");
    expect(must(await s.projects.get(p.id)).settings.version).toBe(2);
  });

  test("every invalid field is reported", async () => {
    const { s, p } = await added();
    const r = await s.projects.changeSettings(p.id, 1, { planGate: "sometimes", mode: "turbo" });
    const issues = !r.ok && isRecord(r.error.details) ? r.error.details.issues : [];
    const paths = Array.isArray(issues)
      ? issues.map((i) => (isRecord(i) ? i.path : undefined))
      : [];
    expect(paths).toContain("settings.planGate");
    expect(paths).toContain("settings.mode");
    expect(must(await s.projects.history(p.id))).toHaveLength(1);
    expect(s.bus.published).toHaveLength(1);
  });

  test("history lists every version newest first", async () => {
    const { s, p } = await added();
    must(await s.projects.changeSettings(p.id, 1, { mode: "premium" }));
    must(await s.projects.changeSettings(p.id, 2, { frontier: true }));
    const h = must(await s.projects.history(p.id));
    expect(h.map((e) => e.version)).toEqual([3, 2, 1]);
    expect(h[2]?.changed).toEqual([]);
  });
});

describe("pack switch guard", () => {
  const guard = (code?: "pack-switch-refused" | "pack-not-installed"): WorkflowPackGuard => ({
    check: async () =>
      code === undefined ? ok(undefined) : err(domainError(code, code, { holders: [] })),
  });
  const withGuard = async (code?: "pack-switch-refused" | "pack-not-installed") => {
    const s = await setup({ packGuard: guard(code) });
    return { s, p: must(await s.projects.add(apiRepo())) };
  };
  const untouched = async (s: Awaited<ReturnType<typeof setup>>, id: ProjectId) => {
    expect(must(await s.projects.get(id)).settings.version).toBe(1);
    expect(must(await s.projects.history(id))).toHaveLength(1);
    expect(s.bus.published).toHaveLength(1);
  };

  test("a refused switch stores nothing", async () => {
    const { s, p } = await withGuard("pack-switch-refused");
    const r = await s.projects.changeSettings(p.id, 1, { workflowPack: "superpowers" });
    expect(!r.ok && r.error.code).toBe("pack-switch-refused");
    await untouched(s, p.id);
  });

  test("an allowed switch is stored", async () => {
    const { s, p } = await withGuard();
    const r = must(await s.projects.changeSettings(p.id, 1, { workflowPack: "superpowers" }));
    expect(r.settings.value.workflowPack).toBe("superpowers");
    expect(s.bus.published[1]).toMatchObject({ payload: { changed: ["workflowPack"] } });
  });

  test("other settings are not guarded", async () => {
    const { s, p } = await withGuard("pack-switch-refused");
    expect(
      must(await s.projects.changeSettings(p.id, 1, { mode: "premium" })).settings.version,
    ).toBe(2);
  });

  test("the current pack is not guarded and stores nothing", async () => {
    const { s, p } = await withGuard("pack-switch-refused");
    must(await s.projects.changeSettings(p.id, 1, { workflowPack: "agent-skills" }));
    await untouched(s, p.id);
  });

  test("a stale version conflicts before the guard", async () => {
    const { s, p } = await withGuard("pack-switch-refused");
    must(await s.projects.changeSettings(p.id, 1, { mode: "premium" }));
    const r = await s.projects.changeSettings(p.id, 1, { workflowPack: "superpowers" });
    expect(!r.ok && r.error.code).toBe("settings-conflict");
  });

  test("the pack guard is not asked for a stale version or an unknown project", async () => {
    let asked = 0;
    const s = await setup({
      packGuard: {
        check: async () => {
          asked += 1;
          return ok(undefined);
        },
      },
    });
    const p = must(await s.projects.add(apiRepo()));
    must(await s.projects.changeSettings(p.id, 1, { mode: "premium" }));
    const patch = { workflowPack: "superpowers" };
    const stale = await s.projects.changeSettings(p.id, 1, patch);
    const unknown = await s.projects.changeSettings(idOf("project", "nope"), 1, patch);
    expect(!stale.ok && stale.error.code).toBe("settings-conflict");
    expect(!unknown.ok && unknown.error.code).toBe("project-not-found");
    expect(asked).toBe(0);
  });

  test("an uninstalled pack is refused", async () => {
    const { s, p } = await withGuard("pack-not-installed");
    const r = await s.projects.changeSettings(p.id, 1, { workflowPack: "ghost" });
    expect(!r.ok && r.error.code).toBe("pack-not-installed");
    await untouched(s, p.id);
  });
});

describe("unknown project", () => {
  test("is refused", async () => {
    const s = await setup();
    const id = idOf("project", "nope");
    for (const r of [
      await s.projects.changeSettings(id, 1, { mode: "premium" }),
      await s.projects.get(id),
      await s.projects.history(id),
    ]) {
      expect(!r.ok && r.error.code).toBe("project-not-found");
    }
  });
});

describe("list", () => {
  test("projects are listed in creation order, not id order", async () => {
    const projectIds = ["project-z", "project-a"];
    let n = 0;
    let e = 0;
    const ids: IdGenerator = {
      next: (kind) =>
        idOf(kind, kind === "project" ? (projectIds[n++] ?? "none") : `${kind}-${++e}`),
    };
    const s = await setup({ ids });
    const a = must(await s.projects.add(apiRepo()));
    s.clock.advance(1);
    const b = must(await s.projects.add(apiRepo("web")));
    expect(a.id).toBe(idOf("project", "project-z"));
    expect(b.id).toBe(idOf("project", "project-a"));
    expect((await s.projects.list()).map((p) => p.id)).toEqual([a.id, b.id]);
  });

  test("empty list", async () => {
    const s = await setup();
    expect(await s.projects.list()).toEqual([]);
  });
});

describe("tracing and publishing", () => {
  test("mode change is traced", async () => {
    const s = await setup();
    const p = must(await s.projects.add(apiRepo()));
    s.tracer.spans.length = 0;
    must(await s.projects.changeSettings(p.id, 1, { mode: "premium" }));
    expect(s.tracer.spans).toEqual([
      { name: "projects.change-settings", attributes: { "project.id": p.id } },
    ]);
  });

  test("add span carries the new project id", async () => {
    const s = await setup();
    const p = must(await s.projects.add(apiRepo()));
    expect(s.tracer.spans.at(-1)).toEqual({
      name: "projects.add-project",
      attributes: { "project.id": p.id },
    });
  });

  test("refusal is visible on the span", async () => {
    const s = await setup();
    const p = must(await s.projects.add(apiRepo()));
    must(await s.projects.changeSettings(p.id, 1, { mode: "premium" }));
    await s.projects.changeSettings(p.id, 1, { frontier: true });
    expect(s.tracer.spans.at(-1)?.attributes["error.code"]).toBe("settings-conflict");
  });

  test("publish failure is logged and the change still succeeds", async () => {
    const s = await setup();
    const p = must(await s.projects.add(apiRepo()));
    s.bus.subscribe("project.settings-changed", () => {
      throw new Error("boom");
    });
    const r = await s.projects.changeSettings(p.id, 1, { mode: "premium" });
    expect(r.ok).toBe(true);
    const warns = s.logger.logs.filter((l) => l.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.msg).toBe("event handler failed");
    expect(warns[0]?.fields?.["eventId"]).toBe(s.bus.published[1]?.id);
  });
});

describe("orchestrator model guard", () => {
  const inPool = { agentId: "pi-ai", modelId: "local/m-1" };
  const other = { agentId: "pi-ai", modelId: "acme/none" };
  const repoWith = (orchestratorModel: typeof inPool) => ({ ...apiRepo(), orchestratorModel });
  const refuseAll: OrchestratorModelGuard = poolModelGuard([]);
  const withPool = async (ids: string[]) => {
    const s = await setup({ modelGuard: poolModelGuard([...ids, "local/m-1"]) });
    return { s, p: must(await s.projects.add(repoWith(inPool))) };
  };

  test("a project with a model outside the pool is refused", async () => {
    const s = await setup({ modelGuard: poolModelGuard(["local/m-1"]) });
    const r = await s.projects.add(repoWith(other));
    expect(!r.ok && r.error.code).toBe("model-not-in-pool");
    expect(await s.projects.list()).toHaveLength(0);
    expect(s.bus.published).toHaveLength(0);
    expect(s.tracer.spans.at(-1)?.attributes["error.code"]).toBe("model-not-in-pool");
  });

  test("a project with a pool model is added", async () => {
    const s = await setup({ modelGuard: poolModelGuard(["local/m-1"]) });
    must(await s.projects.add(repoWith(inPool)));
    expect(s.bus.published.map((e) => e.type)).toEqual(["project.added"]);
  });

  test("a malformed model is refused before the guard", async () => {
    const s = await setup({ modelGuard: refuseAll });
    const r = await s.projects.add(repoWith({ agentId: "pi-ai", modelId: "" }));
    expect(!r.ok && r.error.code).toBe("invalid-settings");
  });

  test("pack refusal wins over the model guard", async () => {
    const s = await setup({
      modelGuard: poolModelGuard(["local/m-1"]),
      packGuard: {
        check: async () => err(domainError("pack-switch-refused", "held", { holders: [] })),
      },
    });
    const p = must(await s.projects.add(repoWith(inPool)));
    const r = await s.projects.changeSettings(p.id, 1, {
      workflowPack: "superpowers",
      orchestratorModel: other,
    });
    expect(!r.ok && r.error.code).toBe("pack-switch-refused");
  });

  test("a change to a pool model is stored", async () => {
    const { s, p } = await withPool(["local/m-2"]);
    const next = { agentId: "pi-ai", modelId: "local/m-2" };
    const r = must(await s.projects.changeSettings(p.id, 1, { orchestratorModel: next }));
    expect(r.settings.version).toBe(2);
    expect(s.bus.published[1]).toMatchObject({ payload: { changed: ["orchestratorModel"] } });
  });

  test("a change outside the pool is refused and stores nothing", async () => {
    const { s, p } = await withPool([]);
    const r = await s.projects.changeSettings(p.id, 1, { orchestratorModel: other });
    expect(!r.ok && r.error.code).toBe("model-not-in-pool");
    expect(must(await s.projects.get(p.id)).settings.version).toBe(1);
    expect(must(await s.projects.history(p.id))).toHaveLength(1);
    expect(s.bus.published).toHaveLength(1);
    expect(s.tracer.spans.at(-1)?.attributes["error.code"]).toBe("model-not-in-pool");
  });

  test("an unchanged model is not guarded", async () => {
    let open = true;
    const accepting = poolModelGuard(["local/m-1"]);
    const s = await setup({
      modelGuard: { check: (ref) => (open ? accepting.check(ref) : refuseAll.check(ref)) },
    });
    const p = must(await s.projects.add(repoWith(inPool)));
    open = false;
    const r = must(
      await s.projects.changeSettings(p.id, 1, { orchestratorModel: inPool, mode: "premium" }),
    );
    expect(r.settings.value.mode).toBe("premium");
  });

  test("an unknown project wins over the model guard", async () => {
    const { s } = await withPool([]);
    const r = await s.projects.changeSettings(idOf("project", "nope"), 1, {
      orchestratorModel: other,
    });
    expect(!r.ok && r.error.code).toBe("project-not-found");
  });

  test("a stale version wins over the model guard", async () => {
    const { s, p } = await withPool([]);
    must(await s.projects.changeSettings(p.id, 1, { mode: "premium" }));
    const r = await s.projects.changeSettings(p.id, 1, { orchestratorModel: other });
    expect(!r.ok && r.error.code).toBe("settings-conflict");
  });
});

describe("listing order", () => {
  test("Projects created in the same instant", async () => {
    for (let round = 0; round < 20; round++) {
      const s = await setupServices({ ids: systemIdGenerator });
      try {
        const api = must(await s.projects.add(apiRepo("api")));
        const web = must(await s.projects.add(apiRepo("web")));
        expect((await s.projects.list()).map((p) => p.id)).toEqual([api.id, web.id]);
      } finally {
        await s.dispose();
      }
    }
  });
});
