import {
  beforeEach,
  test,
  type TrackedRequest,
  type WebFixtures,
  type WebScreen,
} from "@e2e-dev/web";
import { expect } from "e2e";
import { chatMessages, chipMarkup, openQuietChat } from "./support/chat-dialog.ts";
import { chatCalls, chatMergeChange, chatPost } from "./support/chat-seed.ts";
import { openAnswered } from "./support/loaded-screen.ts";
import { quietFor } from "./support/quiet-window.ts";
import { discussionList, region, requirementChip } from "./support/requests-dialog.ts";
import { driveRequest, seedRequest, type SeededRequest } from "./support/requests-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { failAll, gateRequests, topDialog } from "./support/timelines-dialog.ts";
import {
  keptRequests,
  remoteName,
  remoteNames,
  trackRemote,
  untilQuiet,
} from "./support/tracking.ts";

/** The reference batch, the forge batch and the refresh of shown forge items: at most one of each. */
const BATCHES = ["resolveRef", "resolveForgeItem", "refreshForgeItems"];
const READS = ["getItem", "getRequest", "getDiscussion", "getDraft", "resolveRef"];

const VERSIONS_MS = 2000;

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

/** The issue numbers the `resolveForgeItem` batches asked for. */
const forgeNumbers = (requests: readonly TrackedRequest[]): number[] =>
  requests
    .filter((r) => remoteName(r.url) === "resolveForgeItem")
    .flatMap((r) => JSON.parse(r.postData ?? "{}").payloads as string[])
    .flatMap((payload) => /"issue",(\d+)/.exec(atob(payload))?.[1] ?? [])
    .map(Number);

/** Opens a request in a fresh session; returns what it asked for once the page is quiet. */
async function measure(
  launch: WebFixtures["launch"],
  setup: WebScreen,
  scenario: "small" | "large",
) {
  const { ids } = await seedRequest(setup, scenario);
  const before = (await chatCalls(setup)).resolveMany;
  const session = await launch({ name: scenario });
  try {
    const tracker = await trackRemote(session);
    await openAnswered(session, session.screen, `/?d=request:${ids["request"] ?? ""}`, READS);
    await expect(region(session.screen, "Why now")).toBeVisible();
    await expect(requirementChip(session.screen)).toBeVisible();
    if (scenario === "large") {
      await expect(discussionList(session.screen).getByRole("listitem")).toHaveCount(20);
      const dialog = topDialog(session.screen);
      const evidence = dialog.getByRole("list", { name: "Evidence", exact: true });
      await expect(evidence.getByRole("listitem")).toHaveCount(20);
      // Ten lists with ten items in all: each claim cites one reference.
      const claims = dialog.getByRole("list", { name: "Claim evidence", exact: true });
      await expect(claims).toHaveCount(10);
      await expect(claims.getByRole("listitem")).toHaveCount(10);
    }
    await untilQuiet(() => tracker.count);
    const names = remoteNames(tracker);
    return {
      fixed: names.filter((name) => !BATCHES.includes(name)).toSorted(),
      batches: Object.fromEntries(
        BATCHES.map((batch) => [batch, names.filter((name) => name === batch).length]),
      ),
      resolveMany: (await chatCalls(setup)).resolveMany - before,
    };
  } finally {
    await session.dispose();
  }
}

test("Small and large request", async ({ launch, screen }) => {
  const small = await measure(launch, screen, "small");
  const large = await measure(launch, screen, "large");
  expect(small.fixed).toContain("getRequest");
  expect(small.resolveMany).toBeGreaterThan(0);
  expect(large.fixed).toEqual(small.fixed);
  expect(large.resolveMany).toBe(small.resolveMany);
  for (const [batch, count] of Object.entries(large.batches)) {
    expect(count, batch).toBeLessThanOrEqual(1);
    expect(small.batches[batch], batch).toBeLessThanOrEqual(1);
  }
  // Only the large request cites issues; their copies are fresh, so no refresh is due.
  expect(large.batches).toEqual({ resolveRef: 1, resolveForgeItem: 1, refreshForgeItems: 0 });
});

test("Request over a page that shows some of its chips", async ({ agent, context, screen }) => {
  const { projectId, ids } = await seedRequest(screen, "large");
  await chatPost(screen, {
    projectId,
    author: "orchestrator",
    text: `Look at ${chipMarkup("#12", "issue", 12)} of ${chipMarkup("per-ip-cap", "change", ids["per-ip-cap"] ?? "")}`,
  });
  const tracker = await openQuietChat(context, screen, projectId);
  await expect(chatMessages(screen).getByRole("link", /#12/)).toBeVisible();
  const fromClick = tracker.count;
  // The live versions of the new stack arrive after its chips, the order that sends the most.
  const versions = await gateRequests(context, "watchItems");
  await agent.act("Click the question Which header is trusted? in the Waiting for you list");
  await expect(region(screen, "Why now")).toBeVisible();
  const evidence = topDialog(screen).getByRole("list", { name: "Evidence", exact: true });
  await expect(evidence.getByRole("link", /Issue 116/)).toBeVisible();
  await untilQuiet(() => tracker.count);
  versions.release();
  await quietFor(VERSIONS_MS, "the late versions of the stack have been followed");
  await untilQuiet(() => tracker.count);
  const names = remoteNames(tracker).slice(fromClick);
  const sent = Object.fromEntries(
    BATCHES.map((batch) => [batch, names.filter((name) => name === batch).length]),
  );
  expect(sent).toEqual({ resolveRef: 1, resolveForgeItem: 1, refreshForgeItems: 0 });
  // The one forge batch reads the issue the chat already showed, not only the new ones.
  expect(forgeNumbers(keptRequests(tracker).slice(fromClick))).toContain(12);
});

test("Chip the page already held shows the current state", async ({ agent, context, screen }) => {
  const { projectId, ids } = await seedRequest(screen, "small");
  const changeId = ids["per-ip-cap"] ?? "";
  await chatPost(screen, {
    projectId,
    author: "orchestrator",
    text: `Look at ${chipMarkup("per-ip-cap", "change", changeId)}`,
  });
  // A chat that hears of no change, so it keeps what it resolved.
  await failAll(context, "watchChat");
  await openQuietChat(context, screen, projectId);
  const inChat = chatMessages(screen).getByRole("button", /per-ip-cap/);
  await expect(inChat).toContainText("build");
  await chatMergeChange(screen, { projectId, changeId });
  await quietFor(VERSIONS_MS, "the chat stays behind the merge");
  await expect(inChat).toContainText("build");
  await agent.act("Click the question Which header is trusted? in the Waiting for you list");
  const header = topDialog(screen).getByRole("group", { name: "Request header", exact: true });
  await expect(header.getByRole("button", /per-ip-cap/)).toContainText("merged");
});

/** Opens the review of `scenario` in a fresh session; returns what it asked for once quiet. */
async function measureReview(
  launch: WebFixtures["launch"],
  setup: WebScreen,
  scenario:
    "define-gate" | "define-gate-large" | "shaping-review" | "plan-gate" | "plan-gate-large",
  ready: (screen: WebScreen) => Promise<void>,
  prepare?: (seeded: SeededRequest) => Promise<void>,
) {
  const seeded = await seedRequest(setup, scenario);
  await prepare?.(seeded);
  const { ids } = seeded;
  const before = (await chatCalls(setup)).resolveMany;
  const session = await launch({ name: scenario });
  try {
    const tracker = await trackRemote(session);
    const reads = ["getItem", "getRequest", "getDiscussion", "getDraft", "resolveRef"];
    await openAnswered(session, session.screen, `/?d=request:${ids["request"] ?? ""}`, reads);
    await ready(session.screen);
    await untilQuiet(() => tracker.count);
    const names = remoteNames(tracker);
    const count = (wanted: string) => names.filter((name) => name === wanted).length;
    return {
      fixed: names.filter((name) => !BATCHES.includes(name)).toSorted(),
      batches: Object.fromEntries(BATCHES.map((batch) => [batch, count(batch)])),
      count,
      resolveMany: (await chatCalls(setup)).resolveMany - before,
    };
  } finally {
    await session.dispose();
  }
}

const inDialog = (screen: WebScreen, name: string) =>
  topDialog(screen).getByRole("region", { name, exact: true });

test("Small and large delta", async ({ launch, screen }) => {
  const small = await measureReview(launch, screen, "define-gate", async (page) => {
    await expect(inDialog(page, "Per-IP cap")).toBeVisible();
  });
  const large = await measureReview(launch, screen, "define-gate-large", async (page) => {
    await expect(inDialog(page, "Route 24 cap")).toBeVisible();
    const spec = inDialog(page, "Spec changes");
    await expect(spec.getByRole("link", /#208/)).toBeVisible();
    await expect(spec.getByRole("button", /Per-IP cap/)).toHaveCount(5);
  });
  expect(large.fixed).toEqual(small.fixed);
  expect(small.count("getDefineGate")).toBe(1);
  expect(large.count("getDefineGate")).toBe(1);
  // The chips inside the texts may add one reference batch and one forge batch to the frame's.
  for (const batch of ["resolveRef", "resolveForgeItem"]) {
    expect(small.batches[batch], batch).toBeLessThanOrEqual(1);
    expect(large.batches[batch], batch).toBeLessThanOrEqual(2);
    expect((large.batches[batch] ?? 0) - (small.batches[batch] ?? 0), batch).toBeLessThanOrEqual(1);
  }
  // Only the large delta cites issues; their copies are fresh, so no refresh is due.
  expect(small.batches["refreshForgeItems"]).toBe(0);
  expect(large.batches["refreshForgeItems"]).toBe(0);
  expect(large.resolveMany - small.resolveMany).toBeLessThanOrEqual(1);
});

test("Shaping review reads its content once", async ({ launch, screen }) => {
  const review = await measureReview(launch, screen, "shaping-review", async (page) => {
    await expect(inDialog(page, "per-ip-cap")).toBeVisible();
    await expect(inDialog(page, "Findings")).toBeVisible();
  });
  expect(review.count("getShapingReview")).toBe(1);
  expect(review.count("previewNames")).toBeLessThanOrEqual(1);
  for (const [batch, sent] of Object.entries(review.batches)) {
    expect(sent, batch).toBeLessThanOrEqual(1);
  }
});

test("Small and large plan", async ({ launch, screen }) => {
  const small = await measureReview(
    launch,
    screen,
    "plan-gate",
    async (page) => {
      await expect(inDialog(page, "api")).toBeVisible();
      await expect(inDialog(page, "form")).toHaveCount(0);
    },
    // Leaves the plan of one unit.
    ({ projectId, ids }) =>
      driveRequest(screen, {
        projectId,
        requestId: ids["request"] ?? "",
        step: { kind: "write-plan", edit: "remove-unit" },
      }),
  );
  const large = await measureReview(launch, screen, "plan-gate-large", async (page) => {
    await expect(inDialog(page, "unit-20")).toBeVisible();
    await expect(inDialog(page, "Coverage")).toContainText("Rule 12 case 5");
  });
  expect(large.fixed).toEqual(small.fixed);
  expect(small.count("getPlanGate")).toBe(1);
  expect(large.count("getPlanGate")).toBe(1);
  expect(large.batches).toEqual(small.batches);
  for (const [batch, sent] of Object.entries(large.batches)) {
    expect(sent, batch).toBeLessThanOrEqual(1);
  }
});
