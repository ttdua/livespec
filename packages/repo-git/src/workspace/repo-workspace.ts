import type {
  Async,
  Clock,
  EventBus,
  GitAuth,
  GitPort,
  IdGenerator,
  Logger,
  MergeOutcome,
  Tracer,
  WorkingFile,
  WorktreeInfo,
} from "@livespec/contracts";
import type { RepoWorkspaceErrorCode } from "./errors.ts";
import { DirectoryCommit } from "./directory-commit.ts";
import { Integration } from "./integration.ts";
import { Operation } from "./operation.ts";
import { timeoutSchedule, type Schedule } from "./clone-events.ts";
import { ProjectClones, type OpenProjectOptions } from "./project-clones.ts";
import type { ChangeRef, ProjectClone, RepoRef, UnitRef } from "./refs.ts";
import { createSerialQueue } from "./serial.ts";
import { WorktreeLifecycle } from "./worktree-lifecycle.ts";

export type RepoWorkspaceDeps = {
  readonly git: GitPort;
  readonly logger: Logger;
  readonly tracer: Tracer;
  /** Allowed clone URL schemes; default `["https:"]`. */
  readonly schemes?: readonly string[];
  /** Clone events are published only when `bus`, `clock` and `ids` are all given. */
  readonly bus?: EventBus;
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  /** One-shot timer for the progress throttle; default `setTimeout`. */
  readonly schedule?: Schedule;
};

type Out<T> = Async<T, RepoWorkspaceErrorCode>;

/** Main clones, change and unit worktrees, merge, cleanup, fetch, fast-forward and guarded push. */
export class RepoWorkspace {
  readonly #clones: ProjectClones;
  readonly #worktrees: WorktreeLifecycle;
  readonly #integration: Integration;
  readonly #directory: DirectoryCommit;

  constructor(deps: RepoWorkspaceDeps) {
    const op = new Operation(createSerialQueue(), deps.logger, deps.tracer);
    const events =
      deps.bus && deps.clock && deps.ids
        ? {
            bus: deps.bus,
            clock: deps.clock,
            ids: deps.ids,
            logger: deps.logger,
            schedule: deps.schedule ?? timeoutSchedule,
          }
        : undefined;
    this.#clones = new ProjectClones(deps.git, op, deps.schemes ?? ["https:"], events);
    this.#worktrees = new WorktreeLifecycle(deps.git, op, deps.logger);
    this.#integration = new Integration(deps.git, op, deps.logger, deps.schemes ?? ["https:"]);
    this.#directory = new DirectoryCommit(deps.git, op);
  }

  openProject(ref: RepoRef, opts: OpenProjectOptions): Out<ProjectClone> {
    return this.#clones.open(ref, opts);
  }
  openChange(ref: ChangeRef, opts: { from: string }): Out<WorktreeInfo> {
    return this.#worktrees.openChange(ref, opts);
  }
  openUnit(ref: UnitRef): Out<WorktreeInfo> {
    return this.#worktrees.openUnit(ref);
  }
  mergeUnit(ref: UnitRef): Out<MergeOutcome> {
    return this.#worktrees.mergeUnit(ref);
  }
  removeUnit(ref: UnitRef, opts?: { force?: boolean }): Out<void> {
    return this.#worktrees.removeUnit(ref, opts);
  }
  removeChange(ref: ChangeRef, opts?: { force?: boolean }): Out<void> {
    return this.#worktrees.removeChange(ref, opts);
  }
  resolveCommit(ref: RepoRef, rev: string): Out<string> {
    return this.#worktrees.resolveCommit(ref, rev);
  }
  openVerifyBase(ref: RepoRef, opts: { id: string; sha: string }): Out<WorktreeInfo> {
    return this.#worktrees.openVerifyBase(ref, opts);
  }
  removeVerifyBase(ref: RepoRef, opts: { id: string }): Out<void> {
    return this.#worktrees.removeVerifyBase(ref, opts);
  }
  /** Make `dir` hold exactly `files` and commit; `null` when nothing changed. */
  commitDirectory(
    ref: ChangeRef,
    opts: {
      readonly dir: string;
      readonly files: readonly WorkingFile[];
      readonly message: string;
    },
  ): Out<string | null> {
    return this.#directory.run(ref, opts);
  }
  /** Fetches `origin` into the main clone; its branches, index and files stay as they are. */
  fetchMain(ref: RepoRef, opts: { auth?: GitAuth }): Out<void> {
    return this.#integration.fetchMain(ref, opts);
  }
  fastForwardMain(ref: RepoRef, opts: { branch: string; auth?: GitAuth }): Out<string> {
    return this.#integration.fastForwardMain(ref, opts);
  }
  push(ref: RepoRef, opts: { branch: string; auth?: GitAuth }): Out<void> {
    return this.#integration.push(ref, opts);
  }
  excludeSkillLinks(ref: RepoRef, patterns: readonly string[]): Out<void> {
    return this.#integration.excludeSkillLinks(ref, patterns);
  }
}
