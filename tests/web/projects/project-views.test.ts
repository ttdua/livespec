import { describe, expect, test } from "bun:test";
import { idOf, ok } from "@livespec/contracts";
import { checkEnvironment } from "../../../apps/web/src/lib/features/environment/server/check.ts";
import { cloneStates } from "../../../apps/web/src/lib/features/projects/server/clone-states.ts";
import { createCloneJobStore } from "../../../apps/web/src/lib/features/projects/server/clone-job-store.ts";
import { projectRows } from "../../../apps/web/src/lib/features/projects/server/project-rows.ts";
import { searchOutcome } from "../../../apps/web/src/lib/features/projects/server/repository-results.ts";
import { project } from "./support.ts";

describe("projectRows", () => {
  test("maps host/owner/name, connection and clone path in list order", async () => {
    const rows = await projectRows({ list: async () => [project] });
    expect(rows).toEqual([
      {
        id: "p1",
        repository: "github.com/acme/api",
        connection: "github:github.com:octo",
        clonePath: "/p/acme/api",
      },
    ]);
  });
});

describe("searchOutcome", () => {
  const repo = (name: string, push: boolean) => ({
    repo: { host: "github.com", owner: "acme", name },
    defaultBranch: "main",
    private: false,
    permissions: { push, issues: true },
  });

  test("adds the permission state to each result", async () => {
    const out = await searchOutcome(
      { search: async () => ok([repo("api", true), repo("site", false)]) },
      { connection: "c", text: "" },
    );
    expect(out.repositories.map((r) => [r.name, r.selectable, r.missing])).toEqual([
      ["acme/api", true, []],
      ["acme/site", false, ["push"]],
    ]);
  });

  test("a forge failure is its code", async () => {
    const out = await searchOutcome(
      { search: async () => ({ ok: false, error: { code: "unavailable", message: "x" } }) },
      { connection: "c", text: "" },
    );
    expect(out).toEqual({ repositories: [], failure: "unavailable" });
  });
});

describe("cloneStates", () => {
  test("unknown job is null, then follows the store", async () => {
    const store = createCloneJobStore();
    const id = idOf("project", "p1");
    const abort = new AbortController();
    const states = cloneStates(store, id, abort.signal);
    expect((await states.next()).value).toBeNull();
    store.begin(id, Promise.resolve());
    expect((await states.next()).value).toEqual({ outcome: "running" });
    store.update(id, { phase: "receiving", percent: 40 });
    expect((await states.next()).value).toEqual({
      outcome: "running",
      phase: "receiving",
      percent: 40,
    });
    abort.abort();
  });
});

describe("checkEnvironment", () => {
  test("reports the probe output for the given platform", async () => {
    expect(await checkEnvironment({ gitVersion: async () => null }, "darwin")).toEqual({
      git: { status: "missing", command: "brew install git" },
    });
  });
});
