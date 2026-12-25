import { FakeMainSessions } from "@livespec/changes/fakes";
import {
  domainError,
  err,
  type ChangeId,
  type ForgePort,
  type GitAuth,
  type Logger,
  type RequestId,
} from "@livespec/contracts";
import {
  InMemoryGit,
  SequentialIdGenerator,
  noopLogger,
  type InMemoryForge,
} from "@livespec/contracts/fakes";
import { systemClock } from "@livespec/contracts/system";
import type { Scope } from "@livespec/di";
import { changePath, verifyMigrations } from "@livespec/repo-git";
import { sessionsMigrations } from "@livespec/session-pool";
import type { Shipment } from "@livespec/shipping";
import { file, skillMd } from "@livespec/skills/testing";
import { openStore } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { ManualScheduler } from "@livespec/usage/testing";
import { mainSessionRequest } from "../../../../apps/web/src/lib/server/composition/main-session-request.ts";
import {
  ChangesToken,
  DurableDocsToken,
  EffectDispatcherToken,
  ForgeConnectionsToken,
  PacksToken,
  ProjectsToken,
  RepoWorkspaceToken,
  RequestsToken,
  RoutingLogToken,
  ShippingToken,
  UserAnswersToken,
  type AppDatabase,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { sqliteChangeRepositories } from "@livespec/changes";
import { startRequests } from "../../../../apps/web/src/lib/server/composition/wire-requests.ts";
import { startShipping } from "../../../../apps/web/src/lib/server/composition/wire-shipping.ts";
import type { AppAdapters } from "../../../../apps/web/src/lib/server/composition/wire.ts";
import { MODULES, REPO, setup } from "./app-setup.ts";
import { GiteaApi } from "./gitea-api.ts";

const CLONE_URL = "https://github.com/acme/api.git";
export const TOKEN = "tok-octo";
const AUTH: GitAuth = { username: "octo", token: TOKEN };
const CONNECTION = "github:github.com:octo";
/** The clone that acts as the forge's own copy of the repository. */
const FORGE_CLONE = "/forge/acme/api";

/** Two phases, so a change reaches `ship` in one move; only the Ship gate needs the user. */
const SHIP_MANIFEST = `name: short
phases:
${[
  ["build", "self", "[]"],
  ["ship", "human", "[durable-docs]"],
]
  .map(
    ([id, gate, checks]) => `  - id: ${id}
    kind: ${id}
    gate: ${gate}
    checks: ${checks}
    skills:
      main:
        required: [a]
        optional: []
    subagents: []
    fragments: {}`,
  )
  .join("\n")}
loops: {}
limits: {}
`;

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string; message?: string } };
export const must = <T>(r: Res<T>): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}: ${r.error.message ?? ""}`);
  return r.value;
};

/** Main sessions that open the change worktree as the session pool's do, and run no agent. */
class WorktreeMainSessions extends FakeMainSessions {
  app: Scope | undefined;

  constructor(private readonly store: Awaited<ReturnType<typeof testStore>>) {
    super();
  }

  override async open(req: Parameters<FakeMainSessions["open"]>[0]) {
    if (this.app === undefined) throw new Error("the world is not set up");
    const request = mainSessionRequest({
      changes: sqliteChangeRepositories(this.store.db),
      projects: this.app.resolve(ProjectsToken),
      workspace: this.app.resolve(RepoWorkspaceToken),
      logger: noopLogger,
    });
    if ((await request(req)) === undefined) {
      return err(domainError("unavailable", "worktree not opened"));
    }
    return super.open(req);
  }
}

/** Real git effects of the forge: pushed heads reach it, and a merge is a commit on `main`. */
class ForgeSide {
  readonly #mergeShas = new Map<number, string>();
  /** The deletions that were asked for, in order. */
  readonly deletedBranches: string[] = [];
  /** Deleted branches that nobody pushed again; the in-memory remote keeps every branch. */
  readonly #missing = new Set<string>();
  /** Runs once, right after the next merge on the forge. */
  afterMerge: (() => Promise<void>) | undefined;

  constructor(private readonly git: InMemoryGit) {
    const push = git.push.bind(git);
    git.push = async (dir, opts) => {
      const pushed = await push(dir, opts);
      if (pushed.ok) this.#missing.delete(opts.branch);
      return pushed;
    };
  }

  wrap(forge: InMemoryForge): ForgePort {
    const create = forge.createPullRequest.bind(forge);
    const squash = forge.squashMerge.bind(forge);
    const read = forge.getPullRequest.bind(forge);
    const deleteBranch = forge.deleteBranch.bind(forge);
    forge.createPullRequest = async (repo, pr) => {
      const head = await this.branchHead(pr.head);
      if (head !== undefined) forge.setBranchHead(repo, pr.head, head);
      return create(repo, pr);
    };
    forge.squashMerge = async (repo, n, opts) => {
      const merged = await squash(repo, n, opts);
      if (!merged.ok) return merged;
      const sha = await this.#squashToMain(n, opts.expectedHeadSha, opts.title);
      const after = this.afterMerge;
      this.afterMerge = undefined;
      await after?.();
      return { ok: true, value: { sha } };
    };
    forge.getPullRequest = async (repo, n) => {
      const pr = await read(repo, n);
      const mergeSha = this.#mergeShas.get(n);
      return pr.ok && mergeSha !== undefined ? { ok: true, value: { ...pr.value, mergeSha } } : pr;
    };
    forge.deleteBranch = async (repo, branch) => {
      this.deletedBranches.push(branch);
      const deleted = await deleteBranch(repo, branch);
      if (deleted.ok) this.#missing.add(branch);
      return deleted;
    };
    return forge;
  }

  /** The head of a branch in the forge's repository; `undefined` from its deletion to the next push. */
  async branchHead(branch: string): Promise<string | undefined> {
    if (this.#missing.has(branch)) return undefined;
    must(await this.git.fetch(FORGE_CLONE, AUTH));
    const head = await this.git.resolveRef(FORGE_CLONE, `origin/${branch}`);
    return head.ok ? head.value : undefined;
  }

  /** One commit on `main` with everything a merge of `head` changes there. */
  async #squashToMain(n: number, head: string, message: string): Promise<string> {
    const { git } = this;
    must(await git.fetch(FORGE_CLONE, AUTH));
    must(await git.fastForward(FORGE_CLONE, "origin/main"));
    const path = `${FORGE_CLONE}-merge-${n}`;
    must(await git.addWorktree(FORGE_CLONE, { path, branch: `merge-${n}`, from: "main" }));
    must(await git.merge(path, head, { message }));
    for (const changed of must(await git.changedPaths(path, "HEAD"))) {
      const content = await git.readFile(path, changed);
      if (content === null) must(await git.removeFiles(FORGE_CLONE, [changed]));
      else await git.writeFile(FORGE_CLONE, changed, content);
    }
    const { sha } = must(await git.commitAll(FORGE_CLONE, { message }));
    must(await git.push(FORGE_CLONE, { url: CLONE_URL, branch: "main", auth: AUTH }));
    this.#mergeShas.set(n, sha);
    return sha;
  }
}

const testStore = () =>
  createTestStore<AppDatabase>({ modules: [...MODULES, sessionsMigrations, verifyMigrations] });

/**
 * The wired app with an in-memory remote and forge, one project whose main clone is open, and the
 * request and shipping start steps done; `started: false` leaves the shipping one to the test.
 * Effects run only through `runEffects`.
 */
export async function shippingWorld(
  opts: {
    logger?: Logger;
    scheduler?: ManualScheduler;
    before?: (app: Scope) => unknown;
    started?: boolean;
    /** The app reaches the forge through the Gitea adapter and an API that answers like Gitea. */
    gitea?: boolean;
    exitChecks?: Pick<AppAdapters, "unitsExitCheck" | "reviewsExitCheck" | "phaseExitChecks">;
  } = {},
) {
  const { before, started = true, gitea: viaGitea = false, ...rest } = opts;
  const git = new InMemoryGit();
  git.createRemote(CLONE_URL, { "README.md": "x" }, AUTH);
  must(await git.clone(CLONE_URL, FORGE_CLONE, AUTH));
  const forgeSide = new ForgeSide(git);
  const ts = await testStore();
  const mainSessions = new WorktreeMainSessions(ts);
  const ids = new SequentialIdGenerator();
  const shared = { ts, git, mainSessions, ids, defaultForge: true } as const;
  let giteaApi: GiteaApi | undefined;
  const { app, bus, forge, clock, projectId } = await setup({
    ...shared,
    wrapForge: (inner) => {
      const wrapped = forgeSide.wrap(inner);
      if (!viaGitea) return wrapped;
      giteaApi = new GiteaApi(inner, REPO, forgeSide);
      return giteaApi.adapter(systemClock);
    },
    ...rest,
  });
  mainSessions.app = app;
  await before?.(app);
  const packs = app.resolve(PacksToken);
  must(
    await packs.install({
      source: { kind: "git", url: "https://example.test/short.git", ref: "main" },
      snapshot: {
        revision: "r1",
        files: [file("manifest.yaml", SHIP_MANIFEST), file("skills/a/SKILL.md", skillMd("a"))],
      },
    }),
  );
  const projects = app.resolve(ProjectsToken);
  must(await projects.changeSettings(projectId, 1, { workflowPack: "short" }));
  const project = must(await projects.get(projectId));
  const root = project.clonePath.slice(0, -"/acme/api".length);
  const ref = { root, owner: "acme", repo: "api" };
  const workspace = app.resolve(RepoWorkspaceToken);
  must(await workspace.openProject(ref, { url: CLONE_URL, auth: AUTH }));
  startRequests(app);
  if (started) startShipping(app);

  const changes = app.resolve(ChangesToken);
  const shipping = app.resolve(ShippingToken);
  const docs = app.resolve(DurableDocsToken);
  const requests = app.resolve(RequestsToken);

  const shipmentOf = async (id: ChangeId): Promise<Shipment | undefined> =>
    (await shipping.shipments(projectId)).find((s) => s.changeId === id);

  /** Resolves when the shipment of `id` is stored in `stage`; subscribe before the cause. */
  const reached = (id: ChangeId, stage: Shipment["stage"]) => stored(id, (s) => s.stage === stage);

  /** Resolves when the shipment of `id` is stored as `matches` wants; subscribe before the cause. */
  function stored(id: ChangeId, matches: (s: Shipment) => boolean): Promise<Shipment> {
    return new Promise((resolve) => {
      const stop = bus.subscribe("shipment.changed", async ({ payload }) => {
        if (payload.changeId !== id) return;
        const shipment = await shipmentOf(id);
        if (shipment === undefined || !matches(shipment)) return;
        stop();
        resolve(shipment);
      });
    });
  }

  async function writeRequirement(changeId: ChangeId, name: string) {
    const add = async (kind: string, content: unknown) =>
      must(await docs.writeDelta({ projectId, changeId, op: "add", kind, content })).itemId;
    const capabilityId = await add("capability", {
      name: `${name}-capability`,
      purpose: "Caps requests.",
      paths: ["src/**"],
    });
    return add("requirement", {
      capabilityId,
      name: "Per-IP cap",
      text: "It SHALL cap.",
      // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
      scenarios: [{ name: "Over", when: ["too many"], then: ["refused"] }],
    });
  }

  async function link(changeId: ChangeId, name: string, issues: readonly number[]) {
    const label = `livespec:${name}`;
    must(await forge.ensureLabel(REPO, { name: label, color: "ededed" }));
    for (const n of issues) must(await forge.addLabels(REPO, n, [label]));
    const routing = { decision: "attach", changeId, issues };
    const messageId = `msg-${name}`;
    must(
      await app
        .resolve(RoutingLogToken)
        .record({ projectId, messageId, routing, reason: "explicit", evidence: ["x"] }),
    );
  }

  const create = async (name: string, dependsOn: readonly ChangeId[] = []) =>
    must(
      await changes.create(
        { projectId, base: name, dependsOn, context: { summary: "Cap requests per IP" } },
        "user",
      ),
    ).id;

  const worktreeOf = (name: string) => changePath({ ...ref, change: name });

  async function commit(name: string, path: string, message = `add ${path}`): Promise<string> {
    await git.writeFile(worktreeOf(name), path, path);
    return must(await git.commitAll(worktreeOf(name), { message })).sha;
  }

  /** Pushes `branch` from `dir` to the forge as someone with git would. */
  async function pushByHand(dir: string, branch: string): Promise<void> {
    must(await git.push(dir, { url: CLONE_URL, branch, auth: AUTH }));
    forge.setBranchHead(REPO, branch, must(await git.resolveRef(dir, branch)));
  }

  /** The head of a branch in the forge's own repository. */
  async function remoteHead(branch: string): Promise<string> {
    must(await git.fetch(FORGE_CLONE, AUTH));
    return must(await git.resolveRef(FORGE_CLONE, `origin/${branch}`));
  }

  /** Stops the application and wires a new one on the same data, clone and forge. */
  async function restart(): Promise<Scope> {
    await app.dispose();
    const next = await setup({
      ...shared,
      store: openStore<AppDatabase>(ts.path),
      clock,
      wrapForge: () => forge,
      existing: true,
    });
    mainSessions.app = next.app;
    restarted = next.app;
    return next.app;
  }
  let restarted: Scope | undefined;

  /** A started change in `ship` with a commit in its worktree and, on request, a delta and issues. */
  async function shipReady(
    o: { name?: string; issues?: readonly number[]; delta?: boolean } = {},
  ): Promise<ChangeId> {
    const { name = "per-ip-cap", issues = [], delta = false } = o;
    const id = await create(name);
    if (issues.length > 0) await link(id, name, issues);
    must(await changes.start(id, "user"));
    await commit(name, `${name}.ts`);
    if (delta) await writeRequirement(id, name);
    must(await changes.nextPhase(id, "user"));
    return id;
  }

  /** Where a request about a started change comes from: its current phase. */
  async function originOf(changeId: ChangeId) {
    const { state } = must(await changes.get(changeId));
    if (state.stage !== "started") throw new Error("the change is not started");
    const { phaseId, kind: phaseKind, iteration } = state.phase;
    return { phaseId, phaseKind, iteration };
  }

  /** Opens a question about the change with the one option `optionId`. */
  async function openQuestion(changeId: ChangeId, optionId: string) {
    const opened = await requests.open({
      projectId,
      kind: "question",
      subject: { kind: "change", changeId },
      origin: await originOf(changeId),
      content: {
        ask: "Ready?",
        whyNow: "The work is done",
        evidence: [{ kind: "change", id: changeId, version: 1 }],
        options: [{ id: optionId, label: "Yes", consequence: "go on", recommended: true }],
        ifNotAnswered: { blocking: false, onLater: "nothing" },
      },
    });
    return must(opened);
  }

  /** A stored request, because a gate cites evidence besides its change. */
  async function evidenceRequest(changeId: ChangeId) {
    const { id, version } = await openQuestion(changeId, "yes");
    must(await requests.withdraw(id, "only evidence"));
    return { kind: "request", id, version };
  }

  /** The user picks `optionId` of an open request. */
  async function answer(id: RequestId, optionId: string): Promise<void> {
    const { contentVersion } = must(await requests.get(id));
    must(await app.resolve(UserAnswersToken).answer(id, { optionId, contentVersion }));
  }

  async function openShipGate(changeId: ChangeId): Promise<RequestId> {
    const gate = await requests.open({
      projectId,
      kind: "ship-gate",
      subject: { kind: "change", changeId },
      origin: await originOf(changeId),
      content: {
        ask: "Ship it?",
        whyNow: "The work is done",
        evidence: [await evidenceRequest(changeId)],
        ifNotAnswered: { blocking: true, onLater: "the change waits" },
      },
    });
    return must(gate).id;
  }

  /** Opens a Ship gate and answers it as the user; does not wait for the publish. */
  async function approveShipGate(changeId: ChangeId): Promise<RequestId> {
    const id = await openShipGate(changeId);
    await answer(id, "approve");
    return id;
  }

  /** Approves the Ship gate and waits for the open pull request. */
  async function publish(changeId: ChangeId) {
    const open = reached(changeId, "open");
    await approveShipGate(changeId);
    const { pull } = await open;
    if (pull === undefined) throw new Error("an open shipment has a pull request");
    return pull;
  }

  /** The user merges the published change with every check green. */
  async function merge(changeId: ChangeId): Promise<Shipment> {
    const pull = (await shipmentOf(changeId))?.pull;
    if (pull === undefined) throw new Error("the change is not published");
    forge.setChecks(REPO, pull.number, [{ name: "ci", state: "success" }]);
    const { headSha } = pull;
    return must(await shipping.merge({ changeId, actor: "user", headSha, confirmed: true }));
  }

  return {
    app,
    bus,
    clock,
    git,
    forge,
    forgeSide,
    get gitea(): GiteaApi {
      if (giteaApi === undefined) throw new Error("the world has no Gitea API");
      return giteaApi;
    },
    projectId,
    changes,
    docs,
    shipping,
    create,
    commit,
    pushByHand,
    remoteHead,
    restart,
    worktreeOf,
    clonePath: project.clonePath,
    shipReady,
    openShipGate,
    approveShipGate,
    answerQuestion: async (changeId: ChangeId, optionId: string) =>
      answer((await openQuestion(changeId, optionId)).id, optionId),
    publish,
    merge,
    shipmentOf,
    reached,
    stored,
    rowOf: async (id: ChangeId) =>
      (await changes.listChanges(projectId)).find((row) => row.id === id)?.status,
    async runEffects(): Promise<readonly string[]> {
      while ((await app.resolve(EffectDispatcherToken).runDue()) > 0);
      const rows = await ts.db.selectFrom("store_effects").select(["kind", "state"]).execute();
      return rows
        .filter((row) => row.kind.startsWith("shipping."))
        .map((row) => `${row.kind}:${row.state}`)
        .toSorted();
    },
    async disconnect() {
      await ts.db.deleteFrom("forge_connections").execute();
    },
    async connect() {
      must(await app.resolve(ForgeConnectionsToken).connect(CONNECTION));
    },
    async dispose() {
      await (restarted ?? app).dispose();
      await ts.dispose();
      giteaApi?.expectOnlyKnownCalls();
    },
  };
}
