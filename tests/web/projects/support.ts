import {
  err,
  idOf,
  ok,
  domainError,
  type DomainError,
  type GitPort,
  type Result,
} from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  SequentialIdGenerator,
  noopTracer,
} from "@livespec/contracts/fakes";
import type { Connection, TokenSource } from "@livespec/forge";
import { recordingLogger } from "@livespec/forge/testing";
import type { Project, ProjectService } from "@livespec/projects";
import { RepoWorkspace } from "@livespec/repo-git";
import { createCloneJobStore } from "../../../apps/web/src/lib/features/projects/server/clone-job-store.ts";

export const URL_ = "https://github.com/acme/api.git";
export const CLONE_DIR = "/p/acme/api";

export const connection: Connection = {
  ref: "github:github.com:octo",
  forge: "github",
  host: "github.com",
  user: "octo",
  connectedAt: new Date(0),
};

export const project: Project = {
  id: idOf("project", "p1"),
  repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
  integrationBranch: "main",
  clonePath: CLONE_DIR,
  createdAt: new Date(0),
  settings: {
    version: 1,
    value: {
      connection: connection.ref,
      orchestratorModel: { agentId: idOf("agent", "pi-ai"), modelId: "m" },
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

export function tokens(
  result?: Result<string, DomainError<"unauthorized" | "unavailable">>,
): TokenSource {
  const r = result ?? ok("tok-123");
  return { token: async () => r, fresh: async () => r, clear: () => {} };
}

export function removable(opts: { throws?: boolean } = {}) {
  const removed: string[] = [];
  const projects: Pick<ProjectService, "discard"> = {
    async discard(id) {
      if (opts.throws === true) throw new Error("db gone");
      removed.push(id);
      return ok(project);
    },
  };
  return { projects, removed };
}

export function cloneSetup(wrap?: (git: InMemoryGit) => GitPort) {
  const git = new InMemoryGit();
  git.createRemote(URL_, { "a.txt": "a" }, { username: "octo", token: "tok-123" });
  const bus = new InMemoryEventBus();
  const { logger, records } = recordingLogger();
  const workspace = new RepoWorkspace({
    git: wrap?.(git) ?? git,
    logger,
    tracer: noopTracer,
    bus,
    clock: new ManualClock(new Date(0)),
    ids: new SequentialIdGenerator(),
  });
  return { git, bus, logger, records, workspace, store: createCloneJobStore() };
}

/** A git whose clone waits until the signal aborts, then reports a cancelled clone. */
export function pausedGit(git: InMemoryGit): GitPort {
  return new Proxy(git, {
    get(target, prop, receiver) {
      if (prop !== "clone") {
        const value: unknown = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
      return (_url: string, _dir: string, _auth: unknown, opts?: { signal?: AbortSignal }) =>
        new Promise((resolve) => {
          const cancelled = () =>
            resolve(err(domainError("failed", "clone cancelled", { cancelled: true })));
          if (opts?.signal?.aborted === true) return cancelled();
          opts?.signal?.addEventListener("abort", cancelled, { once: true });
        });
    },
  });
}
