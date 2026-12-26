import { beforeEach, test, type WebFixtures, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { chatCalls } from "./support/chat-seed.ts";
import { openAnswered } from "./support/loaded-screen.ts";
import { discussionList, region, requirementChip } from "./support/requests-dialog.ts";
import { seedRequest } from "./support/requests-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { topDialog } from "./support/timelines-dialog.ts";
import { remoteNames, trackRemote, untilQuiet } from "./support/tracking.ts";

/** The reference batch, the forge batch and the refresh of shown forge items: at most one of each. */
const BATCHES = ["resolveRef", "resolveForgeItem", "refreshForgeItems"];
const READS = ["getItem", "getRequest", "getDiscussion", "getDraft", "resolveRef"];

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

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
