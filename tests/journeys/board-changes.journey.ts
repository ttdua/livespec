import { beforeEach, test } from "@e2e-dev/web";
import { expect } from "e2e";
import { resetFixture, seedBoard } from "./support/seed.ts";
import { openPage } from "../../e2e/pending.ts";

beforeEach(async ({ screen }) => {
  await openPage(screen, "/");
  await resetFixture(screen);
});

test("Changes list groups / Groups in flow order", async ({ screen }) => {
  const board = await seedBoard(screen, "flow-order");
  await openPage(screen, `/projects/${board.projectId}`);
  await expect(screen.getByText("Not started (1)")).toBeVisible();
  await expect(screen.getByText("Define (1)")).toBeVisible();
  await expect(screen.getByText("Build (1)")).toBeVisible();
  await expect(screen.getByText("Closed (1)")).toBeVisible();
  await expect(
    screen.getByText(/^(Not started|Define|Plan|Build|Review|Ship|Closed) \(/),
  ).toHaveText(["Not started (1)", "Define (1)", "Build (1)", "Closed (1)"]);
});

test("Changes list groups / Two phases of one kind are two groups", async ({ screen }) => {
  const board = await seedBoard(screen, "two-reviews");
  await openPage(screen, `/projects/${board.projectId}`);
  await expect(
    screen.getByText(/^(Not started|Define|Build|Review 1|Review 2|Ship|Closed) \(/),
  ).toHaveText(["Review 1 (1)", "Review 2 (1)"]);
});

test("Changes list groups / A change without a spec delta stays in its phase group", async ({
  screen,
}) => {
  const board = await seedBoard(screen, "phases-only");
  await openPage(screen, `/projects/${board.projectId}`);
  await expect(screen.getByText("Build (1)")).toBeVisible();
  await expect(screen.getByRole("link", /auth-refresh/)).toBeVisible();
});

test("Board group display / Empty groups are hidden", async ({ screen }) => {
  const board = await seedBoard(screen, "phases-only");
  await openPage(screen, `/projects/${board.projectId}`);
  await expect(
    screen.getByText(/^(Not started|Define|Plan|Build|Review|Ship|Closed) \(/),
  ).toHaveText(["Define (1)", "Build (1)"]);
});

test("Board group display / Closed is folded", async ({ agent, screen }) => {
  const board = await seedBoard(screen, "closed");
  await openPage(screen, `/projects/${board.projectId}`);
  await expect(screen.getByText("Closed (2)")).toBeVisible();
  await expect(screen.getByText("old-cache")).not.toBeVisible();
  await agent.act("Unfold the Closed group");
  await expect(screen.getByText("old-cache")).toBeVisible();
});

test("Closed outcome / Shipped and abandoned are told apart", async ({ agent, screen }) => {
  const board = await seedBoard(screen, "closed");
  await openPage(screen, `/projects/${board.projectId}`);
  await agent.act("Unfold the Closed group");
  await expect(screen.getByRole("link", /old-cache/)).toContainText("Shipped");
  await expect(screen.getByRole("link", /dead-end/)).toContainText("Abandoned");
});

test("Change row details / Row shows every reason", async ({ screen }) => {
  const board = await seedBoard(screen, "reasons");
  await openPage(screen, `/projects/${board.projectId}`);
  const row = screen.getByRole("link", /auth-refresh/);
  await expect(row.getByRole("img", "Waiting for you")).toBeVisible();
  await expect(row).toContainText("#15");
  await expect(row).toContainText("Define gate to review");
  await expect(row).toContainText("paused");
  await expect(row).toContainText("CI running");
});

test("Board rows open dialogs / Row opens the change dialog", async ({
  app,
  agent,
  browser,
  screen,
}) => {
  const board = await seedBoard(browser, "reasons");
  await app.open(`/projects/${board.projectId}`);
  await expect(screen.getByRole("link", /auth-refresh/)).toBeVisible();
  await agent.act("Click the row of change auth-refresh");
  const id = board.ids["auth-refresh"];
  await expect(browser).toHaveURL(new RegExp(`[?&]d=change(:|%3A)${id}$`));
  await expect(
    screen.getByRole("dialog").getByRole("heading", "auth-refresh").first(),
  ).toBeVisible();
});

test("Board row links / Row opens the change page", async ({ agent, screen }) => {
  const board = await seedBoard(screen, "reasons");
  await openPage(screen, `/projects/${board.projectId}`);
  await agent.act("Click the row of change auth-refresh");
  const id = board.ids["auth-refresh"];
  await expect(screen).toHaveURL(new RegExp(`/projects/${board.projectId}/changes/${id}$`));
});

test("Board row order / Waiting rows come first", async ({ screen }) => {
  const board = await seedBoard(screen, "ordering");
  await openPage(screen, `/projects/${board.projectId}`);
  await expect(screen.getByText("Define (3)")).toBeVisible();
  await expect(screen.getByRole("link", /(alpha|beta|gamma)/)).toHaveText([
    /beta/,
    /gamma/,
    /alpha/,
  ]);
});

test("Start from the board / User starts a ready change", async ({ agent, screen }) => {
  const board = await seedBoard(screen, "actions");
  await openPage(screen, `/projects/${board.projectId}`);
  await expect(screen.getByText("Not started (3)")).toBeVisible();
  await agent.act("Click Start on the row per-ip-cap");
  await expect(screen.getByText("Not started (2)")).toBeVisible();
  await expect(screen.getByText("Define (3)")).toBeVisible();
  await expect(screen.getByRole("button", "Start per-ip-cap")).toHaveCount(0);
  await expect(screen.getByRole("button", "Pause per-ip-cap")).toBeVisible();
});

test("Start from the board / Blocked change offers no Start", async ({ screen }) => {
  const board = await seedBoard(screen, "actions");
  await openPage(screen, `/projects/${board.projectId}`);
  await expect(screen.getByRole("link", /audit-log/)).toContainText("blocked");
  await expect(screen.getByRole("link", /audit-log/)).toContainText("waits for old-dep");
  await expect(screen.getByRole("button", "Start audit-log")).toHaveCount(0);
  await expect(screen.getByRole("button", "Start per-ip-cap")).toBeVisible();
});

test("Pause from the board / User pauses a running change", async ({ agent, screen }) => {
  const board = await seedBoard(screen, "actions");
  await openPage(screen, `/projects/${board.projectId}`);
  await agent.act("Click Pause on the row search-index");
  await expect(screen.getByRole("link", /search-index/)).toContainText("paused");
  await expect(screen.getByRole("button", "Pause search-index")).toHaveCount(0);
});

test("Pause from the board / A waiting change can be paused", async ({ screen }) => {
  const board = await seedBoard(screen, "actions");
  await openPage(screen, `/projects/${board.projectId}`);
  await expect(screen.getByRole("button", "Pause auth-refresh")).toBeVisible();
  await expect(screen.getByRole("button", "Start auth-refresh")).toHaveCount(0);
});
