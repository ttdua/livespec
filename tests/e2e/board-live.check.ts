import { test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import {
  addBoardChange,
  boardCalls,
  linkBoardIssue,
  seedBoard,
  setBoardSignal,
  setShippingProblem,
} from "./support/board-seed.ts";
import { openLoaded } from "./support/loaded-screen.ts";
import { quietFor } from "./support/quiet-window.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { openPage } from "../../e2e/pending.ts";
import { trackRemote, untilQuiet } from "./support/tracking.ts";

const rowOf = (screen: WebScreen, name: string) =>
  screen.getByRole("listitem").filter({ hasText: name });
const waiting = (screen: WebScreen, name: string) =>
  rowOf(screen, name).getByRole("img", "Waiting for you", { exact: false });

test("Board updates live / New waiting reason appears live", async ({ screen }) => {
  await resetFixture(screen);
  const { projectId, ids } = await seedBoard(screen, "flow-order");
  await openPage(screen, `/projects/${projectId}`);
  await expect(rowOf(screen, "auth-refresh")).toBeVisible();
  await expect(waiting(screen, "auth-refresh")).toHaveCount(0);
  await setBoardSignal(screen, {
    projectId,
    changeId: ids["auth-refresh"] ?? "",
    reasons: [{ code: "open-request" }],
  });
  await expect(waiting(screen, "auth-refresh")).toBeVisible();
});

test("Board updates live / Created change appears live", async ({ screen }) => {
  await resetFixture(screen);
  const { projectId } = await seedBoard(screen, "flow-order");
  await openPage(screen, `/projects/${projectId}`);
  await expect(rowOf(screen, "per-ip-cap")).toBeVisible();
  await addBoardChange(screen, projectId, "fresh-change");
  const group = screen.locator("details").filter({ hasText: "Not started" });
  await expect(group.getByRole("listitem").filter({ hasText: "fresh-change" })).toBeVisible();
});

test("Board updates live / Linked issue appears live", async ({ screen }) => {
  await resetFixture(screen);
  const { projectId, ids } = await seedBoard(screen, "flow-order");
  await openPage(screen, `/projects/${projectId}`);
  const row = rowOf(screen, "per-ip-cap");
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("#12");
  await linkBoardIssue(screen, { projectId, changeId: ids["per-ip-cap"] ?? "", issue: 12 });
  await expect(row).toContainText("#12");
});

test("Board updates live / Shipping problem appears live", async ({ context, screen }) => {
  const message = "the main clone could not be fast-forwarded (not-fast-forward)";
  await resetFixture(screen);
  const { projectId, ids } = await seedBoard(screen, "flow-order");
  await openLoaded(context, screen, `/projects/${projectId}`, ["watchBoard"]);
  const row = rowOf(screen, "auth-refresh");
  await expect(row).toBeVisible();
  // A late read of the page load must not be what brings the problem to the row.
  const settling = await trackRemote(context);
  await untilQuiet(() => settling.count);
  await settling.stop();
  await expect(row).not.toContainText(message);
  await setShippingProblem(screen, { projectId, changeId: ids["auth-refresh"] ?? "", message });
  await expect(row).toContainText(message);
});

test("Board live stream / Other project ignored", async ({ screen }) => {
  await resetFixture(screen);
  const other = await seedBoard(screen, "phases-only");
  const { projectId, ids } = await seedBoard(screen, "flow-order");
  await openPage(screen, `/projects/${projectId}`);
  await expect(rowOf(screen, "per-ip-cap")).toBeVisible();
  const before = await untilQuiet(() => boardCalls(screen));
  await setBoardSignal(screen, {
    projectId: other.projectId,
    changeId: other.ids["search-index"] ?? "",
    reasons: [{ code: "open-request" }],
  });
  await quietFor(1500, "no board refresh for a signal of another project");
  expect(await boardCalls(screen)).toEqual(before);
  // A signal of this project does refresh, so the equality above means something.
  await setBoardSignal(screen, {
    projectId,
    changeId: ids["auth-refresh"] ?? "",
    reasons: [{ code: "open-request" }],
  });
  await expect(waiting(screen, "auth-refresh")).toBeVisible();
  expect(await boardCalls(screen)).not.toEqual(before);
});

test("Board live stream / Disconnect releases the subscription", async ({ launch, screen }) => {
  await resetFixture(screen);
  const { projectId, ids } = await seedBoard(screen, "flow-order");
  const viewer = await launch({ name: "viewer" });
  await openLoaded(viewer, viewer.screen, `/projects/${projectId}`, ["watchBoard"]);
  await expect(rowOf(viewer.screen, "per-ip-cap")).toBeVisible();
  await viewer.dispose();
  const settled = await untilQuiet(() => boardCalls(screen));
  await setBoardSignal(screen, {
    projectId,
    changeId: ids["auth-refresh"] ?? "",
    reasons: [{ code: "open-request" }],
  });
  await quietFor(1500, "no board refresh after the disconnected stream is released");
  expect(await boardCalls(screen)).toEqual(settled);
});

test("Board actions / Single-flight refresh", async ({ agent, context, screen }) => {
  await resetFixture(screen);
  const { projectId } = await seedBoard(screen, "phases-only");
  const loaded = await openLoaded(context, screen, `/projects/${projectId}`, [
    "waitingForYou",
    "watchBoard",
  ]);
  const row = rowOf(screen, "search-index");
  const pause = row.getByRole("button", "Pause search-index", { exact: false });
  await expect(row).toBeVisible();
  await expect(pause).toBeVisible();
  // A late read of the page load must not be counted as caused by the click.
  const settling = await trackRemote(context);
  await untilQuiet(() => settling.count);
  await settling.stop();
  const names = await loaded.remoteRequestsOf(
    () => agent.act("Click the Pause button of the search-index change"),
    async () => {
      await expect(row.getByText(/paused/)).toBeVisible();
      await expect(pause).toHaveCount(0);
    },
  );
  expect(names).toContain("pauseChange");
  expect(names.filter((name) => name.includes("getBoard"))).toEqual([]);
});
