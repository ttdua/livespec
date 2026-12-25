import {
  domainError,
  err,
  ok,
  type ChangeId,
  type ForgePort,
  type ProjectId,
  type PullRequest,
  type RepoRef,
  type RequestId,
} from "@livespec/contracts";
import type { InMemoryForge } from "@livespec/contracts/fakes";
import type {
  ShipChange,
  ShipChanges,
  ShipDocs,
  ShipForge,
  ShipGates,
  ShipIssueLinks,
  ShipRepo,
} from "../../src/server/ports.ts";

type Issue = { code: string; message: string; subject?: string };

const failure = (code: string, message = `arranged ${code}`) => err(domainError(code, message));

/** Changes kept in memory. `onMerged` stands for the unit that closes the change. */
export class FakeShipChanges implements ShipChanges {
  readonly #changes = new Map<ChangeId, ShipChange>();
  readonly recorded: { id: ChangeId; sha: string }[] = [];
  onMerged: (id: ChangeId) => Promise<void> = async () => {};
  /** Issues that block the merge of a change. */
  readonly issues = new Map<ChangeId, readonly Issue[]>();
  /** Code `mergeIssues` answers instead of a list. */
  issuesFailure: string | undefined;

  put(change: ShipChange): void {
    this.#changes.set(change.id, change);
  }

  update(id: ChangeId, patch: Partial<ShipChange>): void {
    const change = this.#changes.get(id);
    if (change === undefined) throw new Error(`no change ${id}`);
    this.#changes.set(id, { ...change, ...patch, version: change.version + 1 });
  }

  async get(id: ChangeId) {
    return this.#changes.get(id);
  }

  async ofProject(id: ProjectId) {
    return [...this.#changes.values()].filter((c) => c.projectId === id);
  }

  async inShip() {
    return [...this.#changes.values()].filter(
      (c) => c.stage === "started" && c.phase?.kind === "ship",
    );
  }

  async mergeIssues(id: ChangeId) {
    if (this.issuesFailure !== undefined) return failure(this.issuesFailure);
    return ok(this.issues.get(id) ?? []);
  }

  async recordMerge(id: ChangeId, sha: string) {
    const issues = this.issues.get(id) ?? [];
    if (issues.length > 0) {
      return err(domainError("phase-incomplete", "failing exit conditions", { issues }));
    }
    await this.onMerged(id);
    this.update(id, { stage: "merged" });
    this.recorded.push({ id, sha });
    return ok(undefined);
  }
}

export class FakeShipGates implements ShipGates {
  readonly #gates = new Map<string, { requestId: RequestId; isApproved: boolean }>();

  /** Opens a Ship gate that nobody answered. */
  open(id: ChangeId, requestId: RequestId, iteration = 1, phaseId = "ship"): void {
    this.#gates.set(`${id}/${phaseId}/${iteration}`, { requestId, isApproved: false });
  }

  approve(id: ChangeId, requestId: RequestId, iteration = 1, phaseId = "ship"): void {
    this.#gates.set(`${id}/${phaseId}/${iteration}`, { requestId, isApproved: true });
  }

  async approved(id: ChangeId, phaseId: string, iteration: number) {
    const gate = this.#gates.get(`${id}/${phaseId}/${iteration}`);
    return gate?.isApproved === true ? gate.requestId : undefined;
  }
}

export class FakeShipDocs implements ShipDocs {
  lines: readonly string[] = [];

  async deltaLines() {
    return this.lines;
  }
}

type Branch = { commits: { sha: string; ours: boolean }[]; clean: boolean };

/** One branch per change; a push tells `onPush` the new remote head. */
export class FakeShipRepo implements ShipRepo {
  readonly #branches = new Map<ChangeId, Branch>();
  readonly #failures = new Map<keyof ShipRepo, { code: string; message: string }[]>();
  readonly pushes: { id: ChangeId; head: string }[] = [];
  onPush: (id: ChangeId, head: string) => void = () => {};
  /** Runs at the start of the next push. */
  duringPush: (() => Promise<void>) | undefined;
  /** Whether the next export makes a commit. */
  exports = false;
  /** Merge commits the updated main clone does not contain. */
  readonly missing = new Set<string>();
  readonly mainUpdates: string[] = [];
  /** The head that a merge commit, a squash, really holds; `undefined` for a commit nobody made. */
  mergedHeadOf: (mergeSha: string) => Promise<string | undefined> = async () => undefined;
  /** Merge commits that no fetch brings into the clone. */
  readonly unknownMerges = new Set<string>();
  /** Merge commits that hold the work of no head of the branch. */
  readonly foreignMerges = new Set<string>();
  readonly workChecks: { mergeSha: string; head: string }[] = [];
  local: "removed" | "kept" = "removed";
  readonly removals: { id: ChangeId; mergedHead: string }[] = [];

  addBranch(id: ChangeId, head: string): void {
    this.#branches.set(id, { commits: [{ sha: head, ours: false }], clean: true });
  }

  removeBranch(id: ChangeId): void {
    this.#branches.delete(id);
  }

  commit(id: ChangeId, sha: string): void {
    this.#must(id).commits.push({ sha, ours: false });
  }

  /** Adds our own `specs/` export commit. */
  commitExport(id: ChangeId, sha: string): void {
    this.#must(id).commits.push({ sha, ours: true });
  }

  setClean(id: ChangeId, clean: boolean): void {
    this.#must(id).clean = clean;
  }

  failNext(op: keyof ShipRepo, code: string, message = `arranged ${code}`): void {
    this.#failures.set(op, [...(this.#failures.get(op) ?? []), { code, message }]);
  }

  async head(id: ChangeId) {
    const failed = this.#failed("head");
    if (failed !== undefined) return failed;
    const last = this.#branches.get(id)?.commits.at(-1);
    return last === undefined ? failure("not-found") : ok(last.sha);
  }

  async clean(id: ChangeId) {
    return this.#failed("clean") ?? ok(this.#must(id).clean);
  }

  async hasOtherCommits(id: ChangeId, since: string) {
    const failed = this.#failed("hasOtherCommits");
    if (failed !== undefined) return failed;
    const commits = this.#must(id).commits;
    const at = commits.findIndex((c) => c.sha === since);
    return ok(at === -1 || commits.slice(at + 1).some((c) => !c.ours));
  }

  async holdsWork(id: ChangeId, mergeSha: string, head: string) {
    this.workChecks.push({ mergeSha, head });
    const failed = this.#failed("holdsWork");
    if (failed !== undefined) return failed;
    const shas = this.#branches.get(id)?.commits.map((c) => c.sha) ?? [];
    if (shas.includes(mergeSha)) {
      return shas.includes(head)
        ? ok(shas.indexOf(head) <= shas.indexOf(mergeSha))
        : failure("not-found");
    }
    const mergedHead = await this.mergedHeadOf(mergeSha);
    if (mergedHead === undefined || this.unknownMerges.has(mergeSha)) return failure("not-found");
    if (head === mergeSha) return ok(true);
    if (!shas.includes(head)) return failure("not-found");
    return ok(!this.foreignMerges.has(mergeSha) && head === mergedHead);
  }

  async exportAndPush(id: ChangeId) {
    const during = this.duringPush;
    this.duringPush = undefined;
    await during?.();
    const branch = this.#must(id);
    if (!branch.clean) return failure("dirty");
    if (this.exports) {
      this.exports = false;
      branch.commits.push({ sha: `export-${branch.commits.length}`, ours: true });
    }
    const failed = this.#failed("exportAndPush");
    if (failed !== undefined) return failed;
    const head = branch.commits.at(-1)?.sha ?? "";
    this.pushes.push({ id, head });
    this.onPush(id, head);
    return ok(undefined);
  }

  async updateMain(_id: ChangeId, sha: string) {
    const failed = this.#failed("updateMain");
    if (failed !== undefined) return failed;
    this.mainUpdates.push(sha);
    return ok({ contains: !this.missing.has(sha) });
  }

  async removeLocal(id: ChangeId, mergedHead: string) {
    const failed = this.#failed("removeLocal");
    if (failed !== undefined) return failed;
    this.removals.push({ id, mergedHead });
    return ok(this.local);
  }

  #failed(op: keyof ShipRepo) {
    const next = this.#failures.get(op)?.shift();
    return next === undefined ? undefined : failure(next.code, next.message);
  }

  #must(id: ChangeId): Branch {
    const branch = this.#branches.get(id);
    if (branch === undefined) throw new Error(`no branch of ${id}`);
    return branch;
  }
}

type Intercept = (run: () => Promise<unknown>) => Promise<unknown>;

/** `InMemoryForge` behind `ShipForge`, with its calls recorded and single calls intercepted. */
export class FakeShipForge implements ShipForge {
  readonly calls: { op: string; args: readonly unknown[] }[] = [];
  readonly #intercepts = new Map<string, Intercept[]>();
  readonly #forge: ForgePort;
  readonly #deleted = new Set<unknown>();
  /** Code `forProject` answers instead of the forge. */
  failure: string | undefined;
  /** Whether the forge answers `not-found` to every call, as after a lost access. */
  isHidden = false;
  /** Names the head of a merged pull request instead of the forge, as after a push during the merge. */
  nameMergedHead: ((pr: PullRequest) => string) | undefined;

  constructor(
    private readonly inner: InMemoryForge,
    readonly repo: RepoRef,
    public base = "main",
  ) {
    this.#forge = new Proxy<ForgePort>(inner, {
      get: (_target, op) => {
        const method: unknown = Reflect.get(inner, op, inner);
        if (typeof method !== "function") return method;
        return (...args: unknown[]) =>
          this.#call(String(op), args, () => method.apply(inner, args));
      },
    });
  }

  async forProject() {
    if (this.failure !== undefined) return failure(this.failure);
    return ok({ forge: this.#forge, repo: this.repo, base: this.base });
  }

  /** Replaces the next call of `op`; `run` makes the real call. */
  intercept(op: keyof ForgePort, work: Intercept): void {
    this.#intercepts.set(op, [...(this.#intercepts.get(op) ?? []), work]);
  }

  /** Deletes a pull request: it is listed no more, and every later call for it is `not-found`. */
  async deletePull(number: number): Promise<void> {
    await this.inner.closePullRequest(this.repo, number);
    this.#deleted.add(number);
  }

  clearIntercepts(): void {
    this.#intercepts.clear();
  }

  count(op: keyof ForgePort): number {
    return this.calls.filter((c) => c.op === op).length;
  }

  async #named(op: string, args: readonly unknown[], run: () => Promise<unknown>) {
    const name = this.nameMergedHead;
    if (name === undefined || (op !== "getPullRequest" && op !== "updatePullRequest")) return run();
    const answer = await run();
    const pr = await this.inner.getPullRequest(this.repo, Number(args[1]));
    if (!pr.ok || pr.value.state !== "merged") return answer;
    return ok({ ...pr.value, headSha: name(pr.value) });
  }

  async #call(op: string, args: readonly unknown[], run: () => Promise<unknown>) {
    this.calls.push({ op, args });
    const answer = async () =>
      this.isHidden || this.#deleted.has(args[1])
        ? failure("not-found")
        : this.#named(op, args, run);
    const work = this.#intercepts.get(op)?.shift();
    return work === undefined ? answer() : work(answer);
  }
}

export class FakeShipIssueLinks implements ShipIssueLinks {
  readonly links = new Map<ChangeId, readonly number[]>();

  async linked() {
    return new Map(this.links);
  }
}
