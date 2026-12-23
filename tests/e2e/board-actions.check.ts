import { test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import {
  boardCalls,
  boardFailure,
  boardRowUpdatedAt,
  seedBoard,
  setBoardSignal,
} from "./support/board-seed.ts";
import { openLoaded } from "./support/loaded-screen.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { openSettled } from "./support/settled-page.ts";
import { trackRemote } from "./support/tracking.ts";

const rowOf = (screen: WebScreen, name: string) =>
  screen.getByRole("listitem").filter({ hasText: name });
const notStarted = (screen: WebScreen) =>
  screen.locator("details").filter({ hasText: "Not started" });

test("Start from the board / Refused start keeps the row", async ({ agent, screen }) => {
  await resetFixture(screen);
  const { projectId } = await seedBoard(screen, "missing-pack");
  await openSettled(screen, `/projects/${projectId}`);
  const row = rowOf(screen, "per-ip-cap");
  const start = row.getByRole("button", "Start per-ip-cap", { exact: false });
  await expect(start).toBeVisible();
  await agent.act("Click the Start button of the per-ip-cap change");
  await expect(row.getByRole("alert")).toBeVisible();
  await expect(notStarted(screen).getByText("per-ip-cap", { exact: false })).toBeVisible();
  await expect(start).toBeVisible();
});

test("Board actions / Change of another project", async ({ screen }) => {
  await resetFixture(screen);
  const mine = await seedBoard(screen, "phases-only");
  const foreign = await seedBoard(screen, "flow-order");
  const failure = await boardFailure(screen, "startChange", {
    projectId: mine.projectId,
    changeId: foreign.ids["per-ip-cap"] ?? "",
  });
  expect(failure?.status).toBe(404);
  await screen.navigate(`/projects/${foreign.projectId}`);
  await expect(notStarted(screen).getByText("per-ip-cap", { exact: false })).toBeVisible();
});

test("Board read / Unknown project", async ({ screen }) => {
  await screen.navigate("/");
  const failure = await boardFailure(screen, "getBoard", "no-such-project");
  expect(failure).toEqual({ status: 404, message: "Project not found" });
});

test("Time since the last update / Time advances without a request", async ({ launch, screen }) => {
  await resetFixture(screen);
  const { projectId } = await seedBoard(screen, "phases-only");
  const updatedAt = Date.parse(await boardRowUpdatedAt(screen, projectId, "search-index"));
  const clocked = await launch({ name: "clocked" });
  await clocked.clock.install({ time: updatedAt + 59 * 60_000 });
  await openLoaded(clocked, clocked.screen, `/projects/${projectId}`, [
    "waitingForYou",
    "watchBoard",
  ]);
  const row = rowOf(clocked.screen, "search-index");
  await expect(row.getByText("59m", { exact: false })).toBeVisible();
  const tracker = await trackRemote(clocked);
  await clocked.clock.runFor(60_000);
  await expect(row.getByText("1h", { exact: false })).toBeVisible();
  expect(tracker.requests().map((r) => r.url)).toEqual([]);
  // The tracker does see remote requests, so the empty list above means something.
  await boardCalls(clocked.screen);
  await expect.poll(() => tracker.count).toBeGreaterThan(0);
  await clocked.dispose();
  expect((await boardCalls(screen)).reads).toBeGreaterThan(0);
});

test("Board actions / Signal during a refused start still shows", async ({
  agent,
  context,
  screen,
}) => {
  await resetFixture(screen);
  const { projectId, ids } = await seedBoard(screen, "missing-pack");
  await openSettled(screen, `/projects/${projectId}`);
  const row = rowOf(screen, "per-ip-cap");
  await expect(row.getByRole("button", "Start per-ip-cap", { exact: false })).toBeVisible();
  // Hold the command's request so the signal lands while the command is in flight.
  const released = Promise.withResolvers<void>();
  let intercepted = false;
  await context.route(/\/_app\/remote\/[^/]+\/startChange(?![A-Za-z])/, async (route) => {
    intercepted = true;
    await released.promise;
    await route.continue();
  });
  await agent.act("Click the Start button of the per-ip-cap change");
  await expect(row.getByText("Starting…", { exact: false })).toBeVisible();
  await expect.poll(() => intercepted).toBe(true);
  await setBoardSignal(screen, {
    projectId,
    changeId: ids["per-ip-cap"] ?? "",
    reasons: [{ code: "open-request" }],
  });
  released.resolve();
  await expect(row.getByRole("alert")).toBeVisible();
  await expect(row.getByRole("img", "Waiting for you", { exact: false })).toBeVisible();
});
