import type { MainSessions } from "@livespec/changes";
import type { ForgePort, Logger } from "@livespec/contracts";
import type { EffectHandlerContribution } from "../../../../apps/web/src/lib/server/composition/wire-effects.ts";
import { ownProposal } from "../../../../apps/web/src/lib/features/dev-fixture/server/board-seed-ports.ts";
import { verifyFakes } from "../verify-fakes.ts";
import {
  ManualClock,
  noopLogger,
  InMemoryEventBus,
  InMemoryForge,
  noopTracer,
  InMemoryGit,
  SequentialIdGenerator,
} from "@livespec/contracts/fakes";
import { ok, type IdGenerator, type ProjectId, type ShapingId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { docsMigrations } from "@livespec/durable-docs";
import { mcpLibraryMigrations } from "@livespec/mcp-library/server";
import { mcpMigrations } from "@livespec/mcp/server";
import { forgeMigrations } from "@livespec/forge";
import { forgeItemsMigrations } from "@livespec/forge-items";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { inputsMigrations } from "@livespec/inputs";
import { decidersMigrations } from "@livespec/decider-system-one/server";
import { poolsMigrations } from "@livespec/model-pools/server";
import { ScriptedAgentProbe, StaticModelRegistry } from "@livespec/model-pools/fakes";
import { projectsMigrations } from "@livespec/projects";
import { referencesMigrations } from "@livespec/references/server";
import { changesMigrations } from "@livespec/changes";
import { shippingMigrations } from "@livespec/shipping";
import { shapingsMigrations } from "@livespec/shapings";
import type { ProjectForge } from "@livespec/mcp";
import { fakeProjectForge } from "@livespec/mcp/testing";
import { requestsMigrations } from "@livespec/requests";
import { unitsMigrations } from "@livespec/units";
import { reviewsMigrations } from "@livespec/reviews";
import { scoutsMigrations } from "@livespec/scouts";
import { fixLoopMigrations } from "@livespec/fix-loop";
import { FakeMainSessions } from "@livespec/changes/fakes";
import { installBundledPacks, packsMigrations } from "@livespec/packs";
import { skillsMigrations } from "@livespec/skills/server";
import { usageMigrations } from "@livespec/usage";
import { ManualScheduler } from "@livespec/usage/testing";
import { createTestStore } from "@livespec/store/testing";
import { dialogsMigrations } from "../../../../apps/web/src/lib/features/dialogs/server/drafts.store.ts";
import {
  AppSettingsToken,
  ShapingsToken,
  ForgeConnectionsToken,
  PacksToken,
  ProjectsToken,
  RequestsToken,
  UserAnswersToken,
  type AppDatabase,
  type Store,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp, type AppAdapters } from "../../../../apps/web/src/lib/server/composition/wire.ts";

export const MODULES = [
  forgeMigrations,
  projectsMigrations,
  docsMigrations,
  referencesMigrations,
  forgeItemsMigrations,
  mcpMigrations,
  inputsMigrations,
  poolsMigrations,
  decidersMigrations,
  usageMigrations,
  skillsMigrations,
  packsMigrations,
  mcpLibraryMigrations,
  dialogsMigrations,
  changesMigrations,
  shapingsMigrations,
  requestsMigrations,
  unitsMigrations,
  reviewsMigrations,
  scoutsMigrations,
  fixLoopMigrations,
  shippingMigrations,
];

export const REPO = { host: "github.com", owner: "acme", name: "api" };
export const BRIEF = {
  decisions: ["cap it"],
  changes: [
    {
      base: "per-ip-cap",
      intent: "Cap requests per IP",
      scope: "api",
      outOfScope: "ui",
      covers: [1],
    },
  ],
};
export const issueSource = { kind: "issue", number: 1, version: "v1", title: "Cap per IP" };

export const setup = async (
  opts: {
    withForge?: boolean;
    /** No `projectForge`: the default one reads through fake factories and a connected account. */
    defaultForge?: true;
    store?: Store;
    ts?: Awaited<ReturnType<typeof createTestStore<AppDatabase>>>;
    scheduler?: ManualScheduler;
    /** Effect handler contributions passed to the wiring. */
    effectHandlers?: readonly EffectHandlerContribution[];
    logger?: Logger;
    /** Wraps the fake project forge. */
    wrapProjectForge?: (inner: ProjectForge) => ProjectForge;
    clock?: ManualClock;
    /** Default: a new `SequentialIdGenerator`; a restarted app goes on with the first one's. */
    ids?: IdGenerator;
    /** Default: an empty `InMemoryGit`. */
    git?: InMemoryGit;
    /** What the app sees as its forge; default: the in-memory forge itself. */
    wrapForge?: (forge: InMemoryForge) => ForgePort;
    /** Default: `FakeMainSessions`. */
    mainSessions?: MainSessions;
    /** Exit checks passed to the wiring. */
    exitChecks?: Pick<AppAdapters, "unitsExitCheck" | "reviewsExitCheck" | "phaseExitChecks">;
    /** The project already stored in `ts`. */
    existing?: boolean;
  } = {},
) => {
  const ts = opts.ts ?? (await createTestStore<AppDatabase>({ modules: MODULES }));
  const clock = opts.clock ?? new ManualClock(new Date(0));
  const forge = new InMemoryForge({ marker: "<!-- m -->", clock });
  forge.addRepository({ repo: REPO, defaultBranch: "main", private: false });
  const created = await forge.createIssue(REPO, { title: "Cap per IP", body: "b" });
  if (!created.ok) throw new Error("fixture issue");
  const appForge = opts.wrapForge?.(forge) ?? forge;
  const bus = new InMemoryEventBus();
  const wrap = opts.wrapProjectForge ?? ((inner: ProjectForge) => inner);
  const adapters = fakeForgeAdapters();
  const connection = opts.defaultForge === true ? "github:github.com:octo" : "conn-1";
  const app = wireApp({
    bus,
    store: opts.store ?? ts.db,
    clock,
    ids: opts.ids ?? new SequentialIdGenerator(),
    logger: opts.logger ?? noopLogger,
    tracer: noopTracer,
    forge: adapters,
    git: opts.git ?? new InMemoryGit(),
    ...verifyFakes(),
    skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    agentProbe: new ScriptedAgentProbe({}),
    modelRegistry: new StaticModelRegistry([]),
    mainSessions: opts.mainSessions ?? new FakeMainSessions(),
    ...(opts.defaultForge === true
      ? {
          forgeFactories: {
            github: { forConnection: () => ok(appForge) },
            gitea: { forConnection: () => ok(appForge) },
          },
        }
      : opts.withForge === false
        ? {}
        : {
            projectForge: wrap(fakeProjectForge({ "project-1": { forge: appForge, repo: REPO } })),
          }),
    ...(opts.scheduler === undefined ? {} : { scheduler: opts.scheduler }),
    ...(opts.effectHandlers === undefined ? {} : { effectHandlers: opts.effectHandlers }),
    ...opts.exitChecks,
  });
  if (opts.defaultForge === true) {
    adapters.gh.setAccounts([{ host: "github.com", user: "octo" }]);
    adapters.gh.setToken("github.com", "octo", "tok-octo");
  }
  if (opts.existing === true) {
    const [only] = await app.resolve(ProjectsToken).list();
    if (only === undefined) throw new Error("no stored project");
    return { ts, app, bus, forge, clock, projectId: only.id };
  }
  await app.resolve(AppSettingsToken).ensure("/home/u");
  await installBundledPacks(app.resolve(PacksToken));
  if (opts.defaultForge === true) {
    const connected = await app.resolve(ForgeConnectionsToken).connect(connection);
    if (!connected.ok) throw new Error(connected.error.code);
  }
  const added = await app.resolve(ProjectsToken).add({
    repo: { forge: "github", ...REPO },
    integrationBranch: "main",
    connection,
    orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
  });
  if (!added.ok) throw new Error(added.error.code);
  return { ts, app, bus, forge, clock, projectId: added.value.id };
};

export const approvable = async (
  app: Awaited<ReturnType<typeof setup>>["app"],
  projectId: ProjectId,
  brief: unknown = BRIEF,
) => {
  const shapings = app.resolve(ShapingsToken);
  const opened = await shapings.open({ projectId, title: "Cap", sources: [issueSource] }, "agent");
  if (!opened.ok) throw new Error(opened.error.code);
  const submitted = await shapings.submitBrief(opened.value.id, brief, "agent");
  if (!submitted.ok) throw new Error(submitted.error.code);
  return opened.value.id;
};

/** The stored review request of a Shaping in review, as the user reads it. */
export async function reviewOf(app: Scope, shapingId: ShapingId) {
  const shaping = await app.resolve(ShapingsToken).get(shapingId);
  if (!shaping.ok) throw new Error(shaping.error.code);
  const { state } = shaping.value;
  if (state.stage !== "active" || state.review === undefined) throw new Error("not in review");
  const request = await app.resolve(RequestsToken).get(state.review.requestId);
  if (!request.ok) throw new Error(request.error.code);
  return request.value;
}

/** Reads the review request of the Shaping and answers it as the user. */
export async function answerReview(
  app: Scope,
  shapingId: ShapingId,
  answer: "approve" | { notes: string },
) {
  const { id, contentVersion } = await reviewOf(app, shapingId);
  const answers = app.resolve(UserAnswersToken);
  return answer === "approve"
    ? answers.answer(id, {
        optionId: "approve",
        proposal: await ownProposal(app, shapingId),
        contentVersion,
      })
    : answers.requestChanges(id, { notes: answer.notes, contentVersion });
}
