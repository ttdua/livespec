import { idOf, type ChangeId, type ProjectId, type RequestId } from "@livespec/contracts";
import { formatReference, type Reference } from "@livespec/references";
import type { InlineComment, NewRequest } from "@livespec/requests";
import { requirementTarget } from "#lib/features/define-gate/domain.ts";
import type { RequestScenario } from "../schemas/request-seed.ts";
import { createChange, moveTo, unwrap, type StepContext } from "./board-seed-steps.ts";
import { seedPlan, type PlanScenario } from "./plan-seed.ts";
import type { RequestSeedPorts } from "./request-seed-ports.ts";
import {
  draftEvidence,
  isShapingScenario,
  REMOVED_REQUIREMENT,
  seedShapingReview,
  writeGateDrafts,
  writeLargeDrafts,
  type ShapingScenario,
} from "./review-seed.ts";
import { seedSpecs } from "./specs-seed.ts";

export type SeededRequest = { projectId: ProjectId; ids: Record<string, string> };

const CHANGE = "per-ip-cap";
export const CITED_REQUIREMENT = "Per-IP cap";
/** The change of `seedSpecs` whose unapplied delta locks the cited requirement. */
const PENDING_SPEC_CHANGE = "add-cache";
const ASKER = idOf("session", "fixture-asker");
const ISSUE = 12;
const FURTHER_ISSUE_BASE = 100;
const LARGE = { references: 20, claims: 10, messages: 20 } as const;
/** The requirement, the issue and the change of the header question. */
const HEADER_REFERENCES = 3;

type Content = NewRequest["content"];

type Ctx = {
  ports: RequestSeedPorts;
  projectId: ProjectId;
  changeId: ChangeId;
  /** The account reference and repository name of the project on the fixture forge. */
  account: { ref: string; repo: string };
};

type Seed = (ctx: Ctx) => Promise<RequestId>;

/** The living requirement the seeded requests cite. */
async function citedRequirement({ specs }: RequestSeedPorts, projectId: ProjectId) {
  for (const item of await specs.docs.living(projectId)) {
    if (item.kind === "requirement" && item.content.name === CITED_REQUIREMENT) return item;
  }
  throw new Error(`seed: no requirement named ${CITED_REQUIREMENT}`);
}

async function citedReference({ ports, projectId }: Ctx): Promise<Reference> {
  const { id, version } = await citedRequirement(ports, projectId);
  return { kind: "requirement", id, version };
}

async function changeReference({ ports, changeId }: Ctx): Promise<Reference> {
  const change = unwrap(await ports.steps.changes.get(changeId));
  return { kind: "change", id: change.id, version: change.version };
}

function issueReference({ ports, account }: Ctx, number: number): Reference {
  ports.forge.seedItem(account.ref, account.repo, {
    number,
    kind: "issue",
    title: `Issue ${number}`,
    state: "open",
  });
  return { kind: "issue", id: String(number), version: 1 };
}

/** Opens a request of the change from its current phase, asked by the fixture asker. */
async function openRequest(
  ctx: Ctx,
  kind: NewRequest["kind"],
  content: Content,
): Promise<RequestId> {
  const { ports, projectId, changeId } = ctx;
  const change = unwrap(await ports.steps.changes.get(changeId));
  if (change.state.stage !== "started") throw new Error(`seed: change ${changeId} is closed`);
  const { phaseId, kind: phaseKind, iteration } = change.state.phase;
  const opened = await ports.requests.open({
    projectId,
    kind,
    subject: { kind: "change", changeId },
    origin: { phaseId, phaseKind, iteration },
    asker: ASKER,
    content,
  });
  return unwrap(opened).id;
}

const option = (id: string, label: string, consequence: string, recommended = false) => ({
  id,
  label,
  consequence,
  recommended,
  requiresNotes: false,
});

const HEADER_OPTIONS = [
  option("x-real-ip", "X-Real-IP", "The limiter reads the header Nginx sets", true),
  option("x-forwarded-for", "X-Forwarded-For", "The limiter reads the forwarded list"),
];

const FURTHER_OPTIONS = [
  option("forwarded", "Forwarded", "The limiter parses the standard header"),
  option("true-client-ip", "True-Client-IP", "The limiter trusts the CDN"),
  option("socket", "Socket address", "The limiter ignores every header"),
];

function headerQuestion(evidence: readonly Reference[], blocking = true): Content {
  return {
    ask: "Which header is trusted?",
    whyNow: "The limiter needs the client address",
    evidence,
    options: HEADER_OPTIONS,
    allowOwnAnswer: true,
    ifNotAnswered: {
      blocking,
      onLater: blocking ? "The change waits" : "The agent keeps X-Real-IP until then",
    },
  };
}

async function headerEvidence(ctx: Ctx) {
  const requirement = await citedReference(ctx);
  return {
    requirement,
    all: [requirement, issueReference(ctx, ISSUE), await changeReference(ctx)],
  };
}

/** Posts the orchestrator's chat message that carries the Request card. */
async function postCard({ ports, projectId }: Ctx, id: RequestId): Promise<void> {
  unwrap(
    await ports.orchestrator.postOrchestratorMessage({
      projectId,
      text: "A question waits for you",
      key: `requests:card:${id}`,
      widgets: [formatReference({ kind: "request", id, version: 1 })],
    }),
  );
}

async function seedQuestion(ctx: Ctx, blocking = true): Promise<RequestId> {
  const { requirement, all } = await headerEvidence(ctx);
  const id = await openRequest(ctx, "question", {
    ...headerQuestion(all, blocking),
    briefing: [
      { text: "Nginx sets X-Real-IP", evidence: [requirement] },
      { text: "X-Forwarded-For can be spoofed", evidence: [] },
    ],
  });
  await postCard(ctx, id);
  return id;
}

async function seedNeedsNotes(ctx: Ctx): Promise<RequestId> {
  return openRequest(ctx, "scope-decision", {
    ask: "Fix the header check in this change?",
    whyNow: "The check fails outside the planned files",
    evidence: [await changeReference(ctx)],
    options: [
      option("fix-here", "Fix it here", "The change grows by one file"),
      { ...option("skip", "Skip the check", "The check stays off"), requiresNotes: true },
    ],
    ifNotAnswered: { blocking: true, onLater: "The change waits" },
  });
}

type WriteDrafts = (ctx: Ctx) => Promise<void>;

const smallDrafts: WriteDrafts = ({ ports, projectId, changeId }) =>
  writeGateDrafts(ports, { projectId, changeId }, CITED_REQUIREMENT);

/** Nothing admits the references inside the texts, so their forge items are copied here. */
const largeDrafts: WriteDrafts = async (ctx) => {
  const cited: number[] = [];
  const chips = {
    cited: await citedReference(ctx),
    issue: (number: number) => {
      cited.push(number);
      return issueReference(ctx, number);
    },
  };
  await writeLargeDrafts(ctx.ports, ctx, chips);
  await ctx.ports.items.load(
    ctx.projectId,
    cited.map((number) => ({ kind: "issue", number })),
    "now",
  );
};

async function seedGate(ctx: Ctx, writeDrafts: WriteDrafts = smallDrafts): Promise<RequestId> {
  await writeDrafts(ctx);
  const drafts = await draftEvidence(ctx.ports, ctx);
  return openRequest(ctx, "define-gate", {
    ask: "Approve the spec of the per-IP cap?",
    whyNow: "The plan starts from it",
    evidence: [await citedReference(ctx), ...drafts],
    ifNotAnswered: { blocking: true, onLater: "The change waits" },
  });
}

const seedPlanGate =
  (scenario: PlanScenario): Seed =>
  async (ctx) => {
    const plan = await seedPlan(ctx.ports, ctx, scenario);
    return openRequest(ctx, "plan-gate", {
      ask: "Approve the plan of the per-IP cap?",
      whyNow: "The build starts from it",
      evidence: [await changeReference(ctx), ...plan, await citedReference(ctx)],
      ifNotAnswered: { blocking: true, onLater: "The change waits" },
    });
  };

/** A gate of a kind without a view of its own. */
const seedShipGate: Seed = async (ctx) =>
  openRequest(ctx, "ship-gate", {
    ask: "Ship the per-IP cap?",
    whyNow: "The build is done",
    evidence: [await citedReference(ctx)],
    ifNotAnswered: { blocking: true, onLater: "The change waits" },
  });

/** A question that cites the requirement and an ended session of the change. */
const seedSessionQuestion: Seed = async (ctx) => {
  const session = await ctx.ports.storeSession(ctx.projectId, ctx.changeId);
  const evidence: Reference[] = [
    await citedReference(ctx),
    { kind: "session", id: session, version: 1 },
  ];
  return openRequest(ctx, "question", headerQuestion(evidence));
};

type GateComments = (ctx: Ctx) => Promise<InlineComment[]>;

const noComments: GateComments = async () => [];

const citedComment: GateComments = async (ctx) => {
  const { id } = await citedRequirement(ctx.ports, ctx.projectId);
  return [{ target: requirementTarget(id), label: CITED_REQUIREMENT, text: "Name the limit" }];
};

async function seedGateAwaiting(ctx: Ctx, comments = noComments): Promise<RequestId> {
  const id = await seedGate(ctx);
  const { contentVersion } = unwrap(await ctx.ports.requests.get(id));
  unwrap(
    await ctx.ports.answers.requestChanges(id, {
      notes: "Split the scenario",
      comments: await comments(ctx),
      contentVersion,
    }),
  );
  return id;
}

async function seedGateRevised(ctx: Ctx, comments = noComments): Promise<RequestId> {
  const id = await seedGateAwaiting(ctx, comments);
  const { content } = unwrap(await ctx.ports.requests.get(id));
  unwrap(await ctx.ports.requests.revise(id, content, { sessionId: ASKER }));
  return id;
}

/** Adds `count` messages, the user and the asker taking turns. */
async function exchange({ ports }: Ctx, id: RequestId, count: number): Promise<void> {
  for (let n = 1; n <= count; n++) {
    const posted =
      n % 2 === 1
        ? await ports.answers.discuss(id, `Does the proxy set it? (${n})`)
        : await ports.requests.reply(id, ASKER, `The proxy sets it (${n})`);
    unwrap(posted);
  }
}

async function seedAnswered(ctx: Ctx): Promise<RequestId> {
  const id = await seedQuestion(ctx);
  await exchange(ctx, id, 2);
  const { contentVersion } = unwrap(await ctx.ports.requests.get(id));
  unwrap(
    await ctx.ports.answers.answer(id, {
      optionId: "x-real-ip",
      notes: "behind Nginx",
      contentVersion,
    }),
  );
  return id;
}

async function seedWithdrawn(ctx: Ctx): Promise<RequestId> {
  const id = await seedQuestion(ctx);
  unwrap(await ctx.ports.requests.withdraw(id, "change abandoned"));
  return id;
}

async function seedSmall(ctx: Ctx): Promise<RequestId> {
  return openRequest(ctx, "question", headerQuestion([await citedReference(ctx)]));
}

async function seedLarge(ctx: Ctx): Promise<RequestId> {
  const { all } = await headerEvidence(ctx);
  const further = Array.from({ length: LARGE.references - HEADER_REFERENCES }, (_, i) =>
    issueReference(ctx, FURTHER_ISSUE_BASE + i),
  );
  const evidence = [...all, ...further];
  const id = await openRequest(ctx, "question", {
    ...headerQuestion(evidence),
    options: [...HEADER_OPTIONS, ...FURTHER_OPTIONS],
    briefing: Array.from({ length: LARGE.claims }, (_, i) => ({
      text: `Claim ${i + 1} about the client address`,
      evidence: evidence.slice(i, i + 1),
    })),
  });
  await exchange(ctx, id, LARGE.messages);
  return id;
}

type ChangeScenario = Exclude<RequestScenario, ShapingScenario>;

const SEEDS: Record<ChangeScenario, { phase: "define" | "plan" | "build" | "ship"; seed: Seed }> = {
  question: { phase: "build", seed: (ctx) => seedQuestion(ctx) },
  "not-blocking": { phase: "build", seed: (ctx) => seedQuestion(ctx, false) },
  "needs-notes": { phase: "build", seed: seedNeedsNotes },
  gate: { phase: "define", seed: (ctx) => seedGate(ctx) },
  "gate-awaiting": { phase: "define", seed: (ctx) => seedGateAwaiting(ctx) },
  "gate-round-2": { phase: "define", seed: (ctx) => seedGateRevised(ctx) },
  "define-gate": { phase: "define", seed: (ctx) => seedGate(ctx) },
  "define-gate-large": { phase: "define", seed: (ctx) => seedGate(ctx, largeDrafts) },
  "define-gate-round-2": { phase: "define", seed: (ctx) => seedGateRevised(ctx, citedComment) },
  answered: { phase: "build", seed: seedAnswered },
  withdrawn: { phase: "build", seed: seedWithdrawn },
  small: { phase: "build", seed: seedSmall },
  large: { phase: "build", seed: seedLarge },
  "plan-gate": { phase: "plan", seed: seedPlanGate("plan-gate") },
  "plan-gate-gap": { phase: "plan", seed: seedPlanGate("plan-gate-gap") },
  "plan-gate-large": { phase: "plan", seed: seedPlanGate("plan-gate-large") },
  "plan-gate-limits": { phase: "plan", seed: seedPlanGate("plan-gate-limits") },
  "question-session": { phase: "build", seed: seedSessionQuestion },
  "ship-gate": { phase: "ship", seed: seedShipGate },
};

/** The specs of `seedSpecs` with every delta applied, so the cited requirement is not locked. */
async function seedCitableSpecs(ports: RequestSeedPorts, projectId: ProjectId): Promise<void> {
  await seedSpecs(ports.specs, projectId, [REMOVED_REQUIREMENT]);
  const changes = await ports.changes.listChanges(projectId);
  const pending = changes.find((change) => change.name === PENDING_SPEC_CHANGE);
  if (pending === undefined) throw new Error(`seed: no change named ${PENDING_SPEC_CHANGE}`);
  unwrap(await ports.specs.docs.applyOnMerge(projectId, pending.id));
}

/** Seeds the change `per-ip-cap` with the specs it is about, and the request of `scenario`. */
async function seedAboutChange(
  ports: RequestSeedPorts,
  { projectId, scenario: repo }: StepContext,
  { scenario, account }: { scenario: ChangeScenario; account: string },
): Promise<Record<string, string>> {
  await seedCitableSpecs(ports, projectId);
  const changeId = await createChange({ ports: ports.steps, projectId, scenario: repo }, CHANGE);
  const { phase, seed } = SEEDS[scenario];
  await moveTo({ ports: ports.steps, projectId, scenario: repo }, changeId, phase);
  const request = await seed({ ports, projectId, changeId, account: { ref: account, repo } });
  return { request, [CHANGE]: changeId };
}

/**
 * Seeds one request scenario into the project `acme/requests-<scenario>`. A request of a change
 * comes with the specs of `seedSpecs` (all applied) and returns the ids `request` and
 * `per-ip-cap`; a Shaping review returns `request`, `shaping` and `add-login`. Seeding the same
 * scenario again needs `resetFixture` first.
 */
export async function seedRequestScenario(
  ports: RequestSeedPorts,
  scenario: RequestScenario,
): Promise<SeededRequest> {
  const repo = `requests-${scenario}`;
  const account = await ports.forge.connect(repo);
  const projectId = await ports.projects.ensure(repo, account);
  const step = { ports: ports.steps, projectId, scenario: repo };
  const ids = isShapingScenario(scenario)
    ? await seedShapingReview(ports, step, scenario)
    : await seedAboutChange(ports, step, { scenario, account });
  await ports.runEffects();
  return { projectId, ids };
}
