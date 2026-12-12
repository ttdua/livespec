import { publishAfterCommit } from "@livespec/contracts/app";
import {
  err,
  ok,
  type Async,
  type ChangeId,
  type Clock,
  type EventBus,
  type GitAuth,
  type IdGenerator,
  type Logger,
  type ProjectId,
  type Tracer,
  type WorkingFile,
} from "@livespec/contracts";
import type { ChangeRef } from "../workspace/refs.ts";
import type { RepoWorkspace } from "../workspace/repo-workspace.ts";
import { changeBranch } from "../workspace/names.ts";
import { aborted, type SpecsExportErrorCode } from "./errors.ts";
import { specsExported } from "./event.ts";

export type SpecsSource = {
  render(projectId: ProjectId, changeId: ChangeId): Promise<readonly WorkingFile[]>;
};
export type SpecsWorkspace = Pick<RepoWorkspace, "commitDirectory" | "push">;
export type SpecsExportTarget = {
  readonly projectId: ProjectId;
  readonly changeId: ChangeId;
  readonly repo: ChangeRef;
};
export type SpecsExportDeps = {
  readonly source: SpecsSource;
  readonly workspace: SpecsWorkspace;
  readonly bus: EventBus;
  readonly ids: IdGenerator;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

const SPECS_DIR = "specs";

/** Renders a change's durable docs into `specs/` on its branch, commits, publishes and pushes. */
export class SpecsExport {
  readonly #deps: SpecsExportDeps;

  constructor(deps: SpecsExportDeps) {
    this.#deps = deps;
  }

  export(
    t: SpecsExportTarget,
    opts: { readonly signal?: AbortSignal } = {},
  ): Async<string | null, SpecsExportErrorCode> {
    return this.#deps.tracer.span("specs.export", () => this.#export(t, opts.signal), attrs(t));
  }

  exportAndPush(
    t: SpecsExportTarget,
    opts: { readonly auth?: GitAuth; readonly signal?: AbortSignal },
  ): Async<{ readonly exported: string | null }, SpecsExportErrorCode> {
    return this.#deps.tracer.span(
      "specs.exportAndPush",
      () => this.#exportAndPush(t, opts),
      attrs(t),
    );
  }

  async #export(
    t: SpecsExportTarget,
    signal: AbortSignal | undefined,
  ): Async<string | null, SpecsExportErrorCode> {
    const { source, workspace, logger } = this.#deps;
    if (isAborted(signal)) return err(aborted());
    const files = await source.render(t.projectId, t.changeId);
    if (isAborted(signal)) return err(aborted());
    const message = `docs(specs): export ${t.repo.change}`;
    const result = await workspace.commitDirectory(t.repo, { dir: SPECS_DIR, files, message });
    if (!result.ok) return result;
    if (result.value === null) logger.debug("specs.export unchanged", fields(t));
    else await this.#committed(t, result.value);
    return result;
  }

  async #committed(t: SpecsExportTarget, sha: string): Promise<void> {
    const { bus, ids, clock, logger } = this.#deps;
    await publishAfterCommit(bus, [specsExported(ids, clock, t, sha)], logger);
    logger.info("specs.exported", { ...fields(t), sha });
  }

  async #exportAndPush(
    t: SpecsExportTarget,
    opts: { readonly auth?: GitAuth; readonly signal?: AbortSignal },
  ): Async<{ readonly exported: string | null }, SpecsExportErrorCode> {
    const exported = await this.export(t, opts.signal === undefined ? {} : { signal: opts.signal });
    if (!exported.ok) return exported;
    if (opts.signal?.aborted === true) return err(aborted(exported.value ?? undefined));
    const branch = changeBranch(t.repo.change);
    const pushed = await this.#deps.workspace.push(t.repo, {
      branch,
      ...(opts.auth === undefined ? {} : { auth: opts.auth }),
    });
    return pushed.ok ? ok({ exported: exported.value }) : pushed;
  }
}

/** A function, not an inline read: the signal can abort during the awaits between two checks. */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function fields(t: SpecsExportTarget) {
  return { change: t.repo.change };
}

function attrs(t: SpecsExportTarget) {
  return { owner: t.repo.owner, repo: t.repo.repo, change: t.repo.change };
}
