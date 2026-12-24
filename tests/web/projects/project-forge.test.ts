import { describe, expect, test } from "bun:test";
import {
  domainError,
  err,
  idOf,
  ok,
  type DomainError,
  type ForgeErrorCode,
  type ForgePort,
  type ProjectId,
  type Result,
} from "@livespec/contracts";
import { InMemoryForge, ManualClock } from "@livespec/contracts/fakes";
import type { Connection } from "@livespec/forge";
import type { Project, ProjectRepo } from "@livespec/projects";
import { createProjectForge } from "../../../apps/web/src/lib/features/projects/server/project-forge.ts";

const clock = new ManualClock(new Date(0));
const GH = "github:github.com:octo";
const GITEA = "gitea:git.example:work";

const connectionOf = (c: Pick<Connection, "ref" | "forge" | "host"> & Partial<Connection>) => ({
  user: "u",
  connectedAt: new Date(0),
  ...c,
});

const githubRepo: ProjectRepo = { forge: "github", host: "github.com", owner: "acme", name: "api" };
const giteaRepo: ProjectRepo = { forge: "gitea", host: "git.example", owner: "acme", name: "svc" };

function projectOf(id: ProjectId, repo: ProjectRepo, connection: string): Project {
  return {
    id,
    repo,
    integrationBranch: "main",
    clonePath: "/tmp/clone",
    createdAt: new Date(0),
    settings: {
      version: 1,
      value: {
        connection,
        orchestratorModel: { agentId: idOf("agent", "a"), modelId: "m" },
        mode: "standard",
        frontier: false,
        allowTierDown: false,
        planGate: "always",
        dependencyBlock: "start",
        specConcurrency: "lock",
        workflowPack: "agent-skills",
        writableFolders: [],
      },
    },
  };
}

function setup() {
  const p1 = idOf("project", "p1");
  const p2 = idOf("project", "p2");
  const projects = new Map<ProjectId, Project>([
    [p1, projectOf(p1, githubRepo, GH)],
    [p2, projectOf(p2, giteaRepo, GITEA)],
  ]);
  const stored = new Map<string, Connection>([
    [GH, connectionOf({ ref: GH, forge: "github", host: "github.com", user: "octo" })],
    [
      GITEA,
      connectionOf({
        ref: GITEA,
        forge: "gitea",
        host: "git.example",
        baseUrl: "https://git.example",
      }),
    ],
    [
      "github:github.com:other",
      connectionOf({ ref: "github:github.com:other", forge: "github", host: "github.com" }),
    ],
    [
      "github:ghe.example:octo",
      connectionOf({ ref: "github:ghe.example:octo", forge: "github", host: "ghe.example" }),
    ],
    [
      "gitea:github.com:odd",
      connectionOf({ ref: "gitea:github.com:odd", forge: "gitea", host: "github.com" }),
    ],
  ]);
  const githubForge = new InMemoryForge({ marker: "gh", clock });
  const giteaForge = new InMemoryForge({ marker: "gt", clock });
  const calls: Connection[] = [];
  let giteaResult: Result<ForgePort, DomainError<ForgeErrorCode>> = ok(giteaForge);
  const factories = {
    github: {
      forConnection: (c: Connection) => {
        calls.push(c);
        return ok(githubForge);
      },
    },
    gitea: {
      forConnection: (c: Connection) => {
        calls.push(c);
        return giteaResult;
      },
    },
  };
  const forge = createProjectForge({
    projects: {
      get: async (id) => {
        const p = projects.get(id);
        return p === undefined ? err(domainError("project-not-found", "x")) : ok(p);
      },
    },
    connections: {
      get: async (ref) => {
        const c = stored.get(ref);
        return c === undefined ? err(domainError("not-found", "unknown")) : ok(c);
      },
    },
    factories,
  });
  const setConnection = (id: ProjectId, ref: string) => {
    const p = projects.get(id)!;
    projects.set(id, projectOf(id, p.repo, ref));
  };
  return {
    forge,
    p1,
    p2,
    calls,
    githubForge,
    giteaForge,
    setConnection,
    failGitea: () => {
      giteaResult = err(domainError("invalid", "no base URL"));
    },
  };
}

describe("ProjectForge", () => {
  test("Connected GitHub project", async () => {
    const t = setup();
    const r = await t.forge.forProject(t.p1);
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value.forge).toBe(t.githubForge);
    expect(r.value.repo).toEqual({ host: "github.com", owner: "acme", name: "api" });
    expect(t.calls.map((c) => c.ref)).toEqual([GH]);
  });

  test("Connected Gitea project", async () => {
    const t = setup();
    const r = await t.forge.forProject(t.p2);
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value.forge).toBe(t.giteaForge);
    expect(r.value.repo).toEqual({ host: "git.example", owner: "acme", name: "svc" });
  });

  test("Changed connection applies at the next call", async () => {
    const t = setup();
    await t.forge.forProject(t.p1);
    t.setConnection(t.p1, "github:github.com:other");
    await t.forge.forProject(t.p1);
    expect(t.calls.at(-1)?.ref).toBe("github:github.com:other");
  });

  test("Connection not connected", async () => {
    const t = setup();
    t.setConnection(t.p1, "github:github.com:gone");
    const r = await t.forge.forProject(t.p1);
    if (r.ok) throw new Error("expected failure");
    expect(r.error.code).toBe("unavailable");
    expect(r.error.message).toBe(
      "the project's connection github:github.com:gone is not connected",
    );
    expect(t.calls).toEqual([]);
  });

  test("Connection on another host", async () => {
    const t = setup();
    t.setConnection(t.p1, "github:ghe.example:octo");
    const r = await t.forge.forProject(t.p1);
    if (r.ok) throw new Error("expected failure");
    expect(r.error.code).toBe("unavailable");
    expect(r.error.message).toBe(
      "connection github:ghe.example:octo serves github:ghe.example, not the project's github:github.com",
    );
    expect(t.calls).toEqual([]);
  });

  test("Connection of another forge kind", async () => {
    const t = setup();
    t.setConnection(t.p1, "gitea:github.com:odd");
    const r = await t.forge.forProject(t.p1);
    if (r.ok) throw new Error("expected failure");
    expect(r.error.code).toBe("unavailable");
    expect(t.calls).toEqual([]);
  });

  test("Unknown project", async () => {
    const t = setup();
    const r = await t.forge.forProject(idOf("project", "nope"));
    if (r.ok) throw new Error("expected failure");
    expect(r.error.code).toBe("not-found");
    expect(r.error.message).toBe("project nope not found");
  });

  test("Factory failure keeps its code", async () => {
    const t = setup();
    t.failGitea();
    const r = await t.forge.forProject(t.p2);
    if (r.ok) throw new Error("expected failure");
    expect(r.error.code).toBe("invalid");
  });

  test("Composed messages name only references and hosts", async () => {
    const t = setup();
    const messages: string[] = [];
    const collect = async (id: ProjectId) => {
      const r = await t.forge.forProject(id);
      if (r.ok) throw new Error("expected failure");
      messages.push(r.error.message);
    };
    await collect(idOf("project", "nope"));
    t.setConnection(t.p1, "github:github.com:gone");
    await collect(t.p1);
    t.setConnection(t.p1, "github:ghe.example:octo");
    await collect(t.p1);
    expect(messages).toEqual([
      "project nope not found",
      "the project's connection github:github.com:gone is not connected",
      "connection github:ghe.example:octo serves github:ghe.example, not the project's github:github.com",
    ]);
  });
});
