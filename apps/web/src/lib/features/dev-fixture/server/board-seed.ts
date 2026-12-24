import { idOf, type ChangeId, type ProjectId } from "@livespec/contracts";
import {
  FINDINGS,
  abandonChange,
  createChange,
  issueSource,
  mergeChange,
  moveTo,
  openShaping,
  proposedChange,
  signalChange,
  startChange,
  unwrap,
  type BoardSeedPorts,
  type SeedContext,
} from "./board-seed-steps.ts";

export type { BoardSeedPorts } from "./board-seed-steps.ts";

import { TWO_REVIEWS_PACK, twoReviewsPackSource } from "./fixture-pack.ts";
import type { BOARD_SCENARIOS } from "../schemas/seed.ts";

export type BoardScenario = (typeof BOARD_SCENARIOS)[number];

export type BoardSeedInput = { scenario: BoardScenario; count?: number };
export type SeededBoard = { projectId: ProjectId; ids: Record<string, string> };

/** How many rows of each kind the `count` scenario creates when `count` is absent. */
export const DEFAULT_BULK = 20;
const SHAPING_LIMIT = 5;

type Ids = Record<string, string>;
type Seed = (ctx: SeedContext, input: BoardSeedInput) => Promise<Ids>;

async function flowOrder(ctx: SeedContext): Promise<Ids> {
  const cap = await createChange(ctx, "per-ip-cap");
  const search = await createChange(ctx, "search-index");
  const auth = await createChange(ctx, "auth-refresh");
  const old = await createChange(ctx, "old-cache");
  await moveTo(ctx, search, "define");
  await moveTo(ctx, auth, "build");
  await mergeChange(ctx, old);
  return { "per-ip-cap": cap, "search-index": search, "auth-refresh": auth, "old-cache": old };
}

async function phasesOnly(ctx: SeedContext): Promise<Ids> {
  const search = await createChange(ctx, "search-index");
  const auth = await createChange(ctx, "auth-refresh");
  await moveTo(ctx, search, "define");
  await moveTo(ctx, auth, "build");
  return { "search-index": search, "auth-refresh": auth };
}

async function closed(ctx: SeedContext): Promise<Ids> {
  const old = await createChange(ctx, "old-cache");
  const dead = await createChange(ctx, "dead-end");
  await mergeChange(ctx, old);
  await abandonChange(ctx, dead);
  return { "old-cache": old, "dead-end": dead };
}

/** Started one after the other on a moving clock: `alpha` is updated first, `gamma` last. */
async function ordering(ctx: SeedContext): Promise<Ids> {
  const ids: Ids = {};
  for (const name of ["alpha", "beta", "gamma"]) ids[name] = await createChange(ctx, name);
  for (const name of ["alpha", "beta", "gamma"]) {
    await ctx.ports.tick();
    await startChange(ctx, id(ids, name));
  }
  await signalChange(ctx, id(ids, "beta"), [{ code: "open-request" }]);
  return ids;
}

function id(ids: Ids, name: string): ChangeId {
  const found = ids[name];
  if (found === undefined) throw new Error(`seed: no id for ${name}`);
  return idOf("change", found);
}

/** Approving a review refuses amending a started change, so the Shaping is approved before the start. */
async function reasons(ctx: SeedContext): Promise<Ids> {
  const service = ctx.ports.shapings;
  const auth = await createChange(ctx, "auth-refresh");
  const shaping = await openShaping(ctx, "Auth", [issueSource(15)]);
  const brief = { amendments: [{ changeId: auth, note: "Cover token refresh", covers: [15] }] };
  unwrap(await service.submitBrief(shaping, brief, "agent"));
  await ctx.ports.approveReview(shaping);
  await startChange(ctx, auth);
  unwrap(await ctx.ports.changes.pause(auth, "user"));
  await signalChange(ctx, auth, [
    { code: "open-request", detail: "Define gate to review" },
    { code: "external-wait", detail: "CI running" },
  ]);
  return { "auth-refresh": auth, Auth: shaping };
}

async function actions(ctx: SeedContext): Promise<Ids> {
  const cap = await createChange(ctx, "per-ip-cap");
  const dep = await createChange(ctx, "old-dep");
  const audit = await createChange(ctx, "audit-log", [dep]);
  const search = await createChange(ctx, "search-index");
  const auth = await createChange(ctx, "auth-refresh");
  await startChange(ctx, search);
  await startChange(ctx, auth);
  await signalChange(ctx, auth, [{ code: "open-request" }]);
  return {
    "per-ip-cap": cap,
    "old-dep": dep,
    "audit-log": audit,
    "search-index": search,
    "auth-refresh": auth,
  };
}

async function shapings(ctx: SeedContext): Promise<Ids> {
  const { shapings: service } = ctx.ports;
  await ctx.ports.setShapingLimit(SHAPING_LIMIT);
  const rate = await openShaping(ctx, "Rate limits", [
    issueSource(12),
    { kind: "message", messageId: "message-1", version: "v1" },
  ]);
  const login = await openShaping(ctx, "Login review", [issueSource(7)]);
  const old = await openShaping(ctx, "Old idea", [issueSource(3)]);
  unwrap(await service.recordFindings(login, FINDINGS, "agent"));
  const brief = {
    decisions: ["Keep sessions short"],
    changes: [proposedChange("login-hardening", [7])],
  };
  unwrap(await service.submitBrief(login, brief, "agent"));
  unwrap(await service.decline(old, "Not needed", "user"));
  return { "Rate limits": rate, "Login review": login, "Old idea": old };
}

/** Rows, not active Shapings, are what the request-count check needs; the limit stays default. */
async function count(ctx: SeedContext, input: BoardSeedInput): Promise<Ids> {
  const ids: Ids = {};
  for (let i = 1; i <= (input.count ?? DEFAULT_BULK); i++) {
    ids[`bulk-${i}`] = await createChange(ctx, `bulk-${i}`);
    ids[`Bulk ${i}`] = await openShaping(ctx, `Bulk ${i}`, [issueSource(i)]);
  }
  return ids;
}

async function missingPack(ctx: SeedContext): Promise<Ids> {
  const cap = await createChange(ctx, "per-ip-cap");
  await ctx.ports.setWorkflowPack(ctx.projectId, "missing-pack");
  return { "per-ip-cap": cap };
}

async function twoReviews(ctx: SeedContext): Promise<Ids> {
  await ctx.ports.installPack(twoReviewsPackSource);
  await ctx.ports.setWorkflowPack(ctx.projectId, TWO_REVIEWS_PACK);
  const one = await createChange(ctx, "review-one");
  const two = await createChange(ctx, "review-two");
  await moveTo(ctx, one, "review-1");
  await moveTo(ctx, two, "review-2");
  return { "review-one": one, "review-two": two };
}

/** A chat message attached to `per-ip-cap` asking to handle issue 12. */
async function linkedIssue(ctx: SeedContext): Promise<Ids> {
  const cap = await createChange(ctx, "per-ip-cap");
  const routed = await ctx.ports.routing.record({
    projectId: ctx.projectId,
    messageId: "message-linked",
    routing: { decision: "attach", changeId: cap, issues: [12] },
    reason: "attached by the fixture",
    evidence: ["#12"],
  });
  const keptFromFirstSeed = !routed.ok && routed.error.code === "already-routed";
  if (!routed.ok && !keptFromFirstSeed) throw new Error(routed.error.message);
  return { "per-ip-cap": cap };
}

const SEEDS: Record<BoardScenario, Seed> = {
  "flow-order": flowOrder,
  "phases-only": phasesOnly,
  closed,
  ordering,
  reasons,
  actions,
  shapings,
  count,
  "missing-pack": missingPack,
  "two-reviews": twoReviews,
  "linked-issue": linkedIssue,
};

/** Seeds one board scenario into the project `acme/board-<scenario>`; returns the row ids by name. */
export async function seedBoardScenario(
  ports: BoardSeedPorts,
  input: BoardSeedInput,
): Promise<SeededBoard> {
  const projectId = await ports.projects.ensure(`board-${input.scenario}`);
  const ids = await SEEDS[input.scenario]({ ports, projectId, scenario: input.scenario }, input);
  return { projectId, ids };
}
