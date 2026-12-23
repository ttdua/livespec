import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { chatDialog, chatMessages, chipMarkup, openChat, remoteName } from "./support/chat.ts";
import {
  chatCalls,
  chatPost,
  resetFixture,
  seedChat,
  seedSpecs,
  whenHydrated,
  type ChatSeedArg,
} from "./support/fixture.ts";
import {
  FIXTURE_CAPABILITY,
  FIXTURE_SCENARIO,
  INDEX_FIXTURES_CHANGE,
} from "../../apps/web/src/lib/features/dev-fixture/server/fixture-reference-source.ts";
import { untilQuiet } from "./support/request-count.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await resetFixture(page);
});

const message = (page: Page, text: string) => chatMessages(page).filter({ hasText: text });

/** Forge items share one number space: issues 1 to 3, pull requests 11 to 13. */
const FORGE_ITEMS: NonNullable<ChatSeedArg["forgeItems"]> = [
  { number: 1, kind: "issue", title: "Issue 1", state: "open" },
  { number: 2, kind: "issue", title: "Issue 2", state: "open" },
  { number: 3, kind: "issue", title: "Issue 3", state: "closed" },
  { number: 11, kind: "pull-request", title: "Pull 1", state: "open" },
  { number: 12, kind: "pull-request", title: "Pull 2", state: "merged" },
  { number: 13, kind: "pull-request", title: "Pull 3", state: "open" },
];

/** One message text holding `count` chips: a change, an issue and a pull request in turn. */
function chips(count: number): string {
  return Array.from({ length: count }, (_, n) => {
    const number = (n % 3) + 1;
    return [
      "{change:auth-refresh}",
      chipMarkup(`#${number} Issue ${number}`, "issue", number),
      chipMarkup(`#${number + 10} Pull ${number}`, "pull-request", number + 10),
    ][n % 3];
  }).join(" ");
}

type Requests = { names: string[] };

/** Opens `open` in a fresh context; returns what its render asked for, once the page is quiet. */
async function measured(
  browser: Browser,
  setup: Page,
  open: (page: Page, requests: Requests) => Promise<void>,
) {
  const before = await chatCalls(setup);
  const context = await browser.newContext();
  try {
    const own = await context.newPage();
    const requests: Requests = { names: [] };
    own.on("request", (r) => {
      const name = remoteName(r.url());
      if (name !== undefined) requests.names.push(name);
    });
    await open(own, requests);
    await untilQuiet(() => requests.names.length);
    const after = await chatCalls(setup);
    const count = (name: string) => requests.names.filter((n) => n === name).length;
    return {
      resolveRef: count("resolveRef"),
      resolveForgeItem: count("resolveForgeItem"),
      resolveMany: after.resolveMany - before.resolveMany,
      forgeLists: after.forgeLists - before.forgeLists,
    };
  } finally {
    await context.close();
  }
}

test("Chips resolve in one batch / chat text", async ({ browser, page }) => {
  const seed = (repo: string, count: number) =>
    seedChat(page, {
      repo,
      changes: [{ name: "auth-refresh", start: true }],
      forgeItems: FORGE_ITEMS,
      messages: [{ author: "orchestrator", text: `chips ${chips(count)}` }],
    });
  const one = await seed("chips-one", 1);
  const many = await seed("chips-many", 25);
  const render = (projectId: string, count: number) =>
    measured(browser, page, async (own, requests) => {
      await own.goto(`/?d=chat:${projectId}`);
      await expect(message(own, "chips").locator("a, button")).toHaveCount(count);
      await untilQuiet(() => requests.names.length);
    });
  const small = await render(one.projectId, 1);
  const large = await render(many.projectId, 25);
  expect(small).toEqual({ resolveRef: 1, resolveMany: 1, resolveForgeItem: 0, forgeLists: 0 });
  expect(large).toEqual({ resolveRef: 1, resolveMany: 1, resolveForgeItem: 1, forgeLists: 1 });
});

test("Chips resolve in one batch / dialog text", async ({ browser, page }) => {
  // The text of the requirement `Burst` holds three chips of three kinds.
  const id = await seedSpecs(page, "chips-batch");
  const text = await measured(browser, page, async (own, requests) => {
    await own.goto(`/projects/${id}/specs`);
    await whenHydrated(own);
    await own.getByRole("button", { name: /rate-limit/ }).click();
    await own.getByRole("dialog").last().getByRole("button", { name: /Burst/ }).click();
    const burst = own.getByRole("dialog").last();
    await expect(burst.getByRole("link", { name: /Rate limit bug/ })).toBeVisible();
    await expect(burst.getByRole("button", { name: /seed-docs/ })).toBeVisible();
    await expect(burst.getByRole("button", { name: /Per-IP cap/ })).toBeVisible();
    await untilQuiet(() => requests.names.length);
  });
  // The specs project has no connected forge account: the forge batch is one request, it lists nothing.
  expect(text).toEqual({ resolveRef: 1, resolveMany: 1, resolveForgeItem: 1, forgeLists: 0 });
});

test("Markup in text is not rendered", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    changes: [{ name: "auth-refresh" }],
    messages: [{ author: "orchestrator", text: "bold <b>x</b> and {change:auth-refresh}" }],
  });
  await openChat(page, projectId);
  const line = message(page, "bold");
  await expect(line).toContainText("<b>x</b>");
  await expect(line.getByRole("button", { name: /auth-refresh/ })).toBeVisible();
  await expect(line.locator("b")).toHaveCount(0);
});

test("Chip shows title and state", async ({ page }) => {
  const { projectId, ids } = await seedChat(page, {
    changes: [{ name: "per-ip-cap", phase: "build" }],
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  // The stored chip cites version 1; the change has moved on since.
  await chatPost(page, {
    projectId,
    author: "orchestrator",
    text: `see ${chipMarkup("cap", "change", ids["per-ip-cap"] ?? "")}`,
  });
  await openChat(page, projectId);
  const chip = message(page, "see").getByRole("button");
  await expect(chip).toContainText("per-ip-cap");
  await expect(chip).toContainText("phase build");
  await expect(chip).toContainText("changed");
});

test("Item not in the index", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("ghost", "change", "gone")}` }],
  });
  await openChat(page, projectId);
  const chip = message(page, "see").getByRole("button");
  await expect(chip).toContainText("ghost");
  await expect(chip).toContainText("not found");
});

test("Open pull request chip", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    forgeItems: [
      { number: 30, kind: "pull-request", title: "Add Retry-After header", state: "open" },
    ],
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("#30", "pull-request", 30)}` }],
  });
  await openChat(page, projectId);
  const chip = message(page, "see").getByRole("link");
  await expect(chip).toContainText("#30");
  await expect(chip).toContainText("PR");
  await expect(chip).toContainText("Add Retry-After header");
  await expect(chip).toContainText("open");
  await expect(chip).toHaveAttribute("href", "https://github.com/acme/chat/pull/30");
  await expect(chip).toHaveAttribute("rel", "noopener noreferrer");
  await expect(chip).toHaveAttribute("target", "_blank");
});

test("Closed issue chip", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    forgeItems: [{ number: 7, kind: "issue", title: "Old bug", state: "closed" }],
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("#7 Old bug", "issue", 7)}` }],
  });
  await openChat(page, projectId);
  const chip = message(page, "see").getByRole("link");
  await expect(chip).toContainText("#7");
  await expect(chip).toContainText("Old bug");
  await expect(chip).toContainText("not open");
});

test("Forge unreachable", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    forge: "unavailable",
    messages: [
      { author: "orchestrator", text: `see ${chipMarkup("#12 Rate limit bug", "issue", 12)}` },
    ],
  });
  await openChat(page, projectId);
  const chip = message(page, "see").getByRole("link");
  await expect(chip).toContainText("Rate limit bug");
  await expect(chip).toHaveAttribute("href", "https://github.com/acme/chat/issues/12");
});

/**
 * Reaches `target` with real key presses and no reliance on focus wrap: focus it, step one
 * element back with Shift+Tab, then step forward with Tab onto it.
 */
async function tabTo(page: Page, target: Locator): Promise<void> {
  await target.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(target).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(target).toBeFocused();
}

test("Chip path tooltip on hover and keyboard focus", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    changes: [{ name: INDEX_FIXTURES_CHANGE }],
    messages: [
      {
        author: "orchestrator",
        text: `caps ${chipMarkup("Fixture capability", "capability", FIXTURE_CAPABILITY.id)} and ${chipMarkup("Fixture scenario", "scenario", FIXTURE_SCENARIO.id)}`,
      },
    ],
  });
  await openChat(page, projectId);
  const line = message(page, "caps");
  // A capability has a dialog (clickable chip); a scenario has none (disclosure chip).
  for (const [name, path] of [
    [/Fixture capability/, FIXTURE_CAPABILITY.path],
    [/Fixture scenario/, FIXTURE_SCENARIO.path],
  ] as const) {
    const chip = line.getByRole("button", { name });
    const tip = chip.getByRole("tooltip");
    await expect(chip).toContainText(path === FIXTURE_CAPABILITY.path ? "capability" : "scenario");
    await expect(tip).toBeHidden();
    await chip.hover();
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(path);
    await page.mouse.move(0, 0);
    await expect(tip).toBeHidden();
    await chatDialog(page).getByRole("textbox", { name: "Message" }).focus();
    await tabTo(page, chip);
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(path);
    await chatDialog(page).getByRole("textbox", { name: "Message" }).focus();
    await expect(tip).toBeHidden();
  }
});

test("Disclosure of an unclickable chip", async ({ page }) => {
  // A scenario has no dialog, so its chip only discloses its path.
  const { projectId } = await seedChat(page, {
    changes: [{ name: INDEX_FIXTURES_CHANGE }],
    messages: [
      {
        author: "orchestrator",
        text: `see ${chipMarkup("Fixture scenario", "scenario", FIXTURE_SCENARIO.id)}`,
      },
    ],
  });
  await openChat(page, projectId);
  const chip = message(page, "see").getByRole("button", { name: /Fixture scenario/ });
  const tip = chip.getByRole("tooltip");
  await expect(chip).toHaveAttribute("aria-expanded", "false");
  await expect(tip).toBeHidden();
  await chip.click();
  await expect(chip).toHaveAttribute("aria-expanded", "true");
  await expect(tip).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(tip).toBeVisible();
  await chip.click();
  await page.mouse.move(0, 0);
  await expect(chip).toHaveAttribute("aria-expanded", "false");
  await expect(tip).toBeHidden();
});

test("Kind with its own related panel", async ({ page }) => {
  await page.goto("/?d=fixture-related:r1");
  const dialog = chatDialog(page);
  await expect(dialog.getByTestId("fixture-related-panel")).toContainText("Related fixture r1");
  await expect(dialog.getByRole("button", { name: "Work" })).toHaveCount(0);
});

test("Unresolved forge chip label on focus", async ({ page }) => {
  const { projectId } = await seedChat(page, {
    messages: [
      { author: "orchestrator", text: `see ${chipMarkup("Old ticket", "issue", "legacy")}` },
    ],
  });
  await openChat(page, projectId);
  const chip = message(page, "see").getByRole("button", { name: /legacy/ });
  const tip = chip.getByRole("tooltip");
  await expect(tip).toBeHidden();
  await chatDialog(page).getByRole("textbox", { name: "Message" }).focus();
  await tabTo(page, chip);
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText("Old ticket");
  await chatDialog(page).getByRole("textbox", { name: "Message" }).focus();
  await expect(tip).toBeHidden();
});
