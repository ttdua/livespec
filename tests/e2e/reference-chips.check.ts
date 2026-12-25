import { beforeEach, test, type WebContext, type WebFixtures, type WebScreen } from "@e2e-dev/web";
import { expect, type Locator } from "e2e";
import {
  FIXTURE_CAPABILITY,
  FIXTURE_SCENARIO,
  INDEX_FIXTURES_CHANGE,
} from "../../apps/web/src/lib/features/dev-fixture/server/fixture-reference-source.ts";
import { openPage, whenLoaded } from "../../e2e/pending.ts";
import {
  chatDialog,
  chatMessages,
  chipMarkup,
  openChat,
  openLoadedChat,
} from "./support/chat-dialog.ts";
import { chatCalls, chatPost, seedChat, type ChatSeedArg } from "./support/chat-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { seedSpecs } from "./support/specs-seed.ts";
import { remoteNames, trackRemote, untilQuiet } from "./support/tracking.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const message = (screen: WebScreen, text: string) => chatMessages(screen).filter({ hasText: text });

type ForgeItems = NonNullable<ChatSeedArg["forgeItems"]>;

/** The items with a stored copy that says what the forge says, fresh for a minute from the seed. */
const copied = (items: ForgeItems): ForgeItems =>
  items.map((item) => ({ ...item, copy: item.state }));

/** Forge items share one number space: issues 1 to 3, pull requests 11 to 13. */
const FORGE_ITEMS: ForgeItems = [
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

/**
 * Opens a fresh session; returns what the render of `open` asked for, once the page is quiet.
 * `sessionName` must be fixed: a recording of an agent step in the session is keyed by it.
 */
async function measured(
  launch: WebFixtures["launch"],
  sessionName: string,
  setup: WebScreen,
  open: (session: WebContext) => Promise<void>,
) {
  const before = await chatCalls(setup);
  const session = await launch({ name: sessionName });
  try {
    const tracker = await trackRemote(session);
    await open(session);
    await untilQuiet(() => tracker.count, { samples: 6 });
    const after = await chatCalls(setup);
    const names = remoteNames(tracker);
    const count = (name: string) => names.filter((n) => n === name).length;
    return {
      resolveRef: count("resolveRef"),
      resolveForgeItem: count("resolveForgeItem"),
      refreshForgeItems: count("refreshForgeItems"),
      forgeReads: after.forgeReads - before.forgeReads,
      resolveMany: after.resolveMany - before.resolveMany,
      forgeLists: after.forgeLists - before.forgeLists,
    };
  } finally {
    await session.dispose();
  }
}

test("Chips resolve in one batch / chat text", async ({ launch, screen }) => {
  // Seeded right before its render: a copy is fresh for one minute of the real clock.
  const render = async (repo: string, count: number) => {
    const { projectId } = await seedChat(screen, {
      repo,
      changes: [{ name: "auth-refresh", start: true }],
      forgeItems: copied(FORGE_ITEMS),
      messages: [{ author: "orchestrator", text: `chips ${chips(count)}` }],
    });
    return measured(launch, `chips-text-${count}`, screen, async (session) => {
      await session.screen.navigate(`/?d=chat:${projectId}`, { waitUntil: "load" });
      await expect(
        session.screen.locator("a, button", { within: message(session.screen, "chips") }),
      ).toHaveCount(count);
    });
  };
  const small = await render("chips-one", 1);
  const large = await render("chips-many", 25);
  const quiet = {
    resolveRef: 1,
    resolveMany: 1,
    forgeLists: 0,
    refreshForgeItems: 0,
    forgeReads: 0,
  };
  expect(small).toEqual({ ...quiet, resolveForgeItem: 0 });
  expect(large).toEqual({ ...quiet, resolveForgeItem: 1 });
});

test("Chips resolve in one batch / dialog text", async ({ launch, screen }) => {
  // The text of the requirement `Burst` holds three chips of three kinds.
  const id = await seedSpecs(screen, "chips-batch");
  const text = await measured(launch, "chips-dialog", screen, async (session) => {
    const own = session.screen;
    await openPage(own, `/projects/${id}/specs`);
    await expect(own.getByRole("button", /rate-limit/)).toBeVisible();
    await session.agent.act("Click the capability rate-limit");
    await expect(own.getByRole("dialog").last().getByRole("button", /Burst/)).toBeVisible();
    await whenLoaded(own);
    await session.agent.act("Click the requirement Burst in the open dialog");
    const burst = own.getByRole("dialog").last();
    await expect(burst.getByRole("link", /Rate limit bug/)).toBeVisible();
    await expect(burst.getByRole("button", /seed-docs/)).toBeVisible();
    await expect(burst.getByRole("button", /Per-IP cap/)).toBeVisible();
  });
  // The specs project has no connected forge account: the chip without a copy is asked for once,
  // and the forge is neither read nor listed.
  expect(text).toEqual({
    resolveRef: 1,
    resolveMany: 1,
    resolveForgeItem: 1,
    refreshForgeItems: 1,
    forgeReads: 0,
    forgeLists: 0,
  });
});

test("Markup in text is not rendered", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    changes: [{ name: "auth-refresh" }],
    messages: [{ author: "orchestrator", text: "bold <b>x</b> and {change:auth-refresh}" }],
  });
  await openChat(screen, projectId);
  const line = message(screen, "bold");
  await expect(line).toContainText("<b>x</b>");
  await expect(line.getByRole("button", /auth-refresh/)).toBeVisible();
  await expect(screen.locator("b", { within: line })).toHaveCount(0);
});

test("Chip shows title and state", async ({ screen }) => {
  const { projectId, ids } = await seedChat(screen, {
    changes: [{ name: "per-ip-cap", phase: "build" }],
    messages: [{ author: "orchestrator", text: "first message" }],
  });
  // The stored chip cites version 1; the change has moved on since.
  await chatPost(screen, {
    projectId,
    author: "orchestrator",
    text: `see ${chipMarkup("cap", "change", ids["per-ip-cap"] ?? "")}`,
  });
  await openChat(screen, projectId);
  const chip = message(screen, "see").getByRole("button");
  await expect(chip).toContainText("per-ip-cap");
  await expect(chip).toContainText("phase build");
  await expect(chip).toContainText("changed");
});

test("Item not in the index", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("ghost", "change", "gone")}` }],
  });
  await openChat(screen, projectId);
  const chip = message(screen, "see").getByRole("button");
  await expect(chip).toContainText("ghost");
  await expect(chip).toContainText("not found");
});

test("Open pull request chip", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    forgeItems: [
      {
        number: 30,
        kind: "pull-request",
        title: "Add Retry-After header",
        state: "open",
        copy: "open",
      },
    ],
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("#30", "pull-request", 30)}` }],
  });
  await openChat(screen, projectId);
  const chip = message(screen, "see").getByRole("link");
  await expect(chip).toContainText("#30");
  await expect(chip).toContainText("PR");
  await expect(chip).toContainText("Add Retry-After header");
  await expect(chip).toContainText("open");
  await expect(chip).toHaveAttribute("href", "https://github.com/acme/chat/pull/30");
  await expect(chip).toHaveAttribute("rel", "noopener noreferrer");
  await expect(chip).toHaveAttribute("target", "_blank");
});

test("Closed issue chip", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    forgeItems: copied([{ number: 7, kind: "issue", title: "Old crash", state: "closed" }]),
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("#7 Old bug", "issue", 7)}` }],
  });
  await openChat(screen, projectId);
  const chip = message(screen, "see").getByRole("link");
  await expect(chip).toContainText("#7");
  await expect(chip).toContainText("Old crash");
  await expect(chip).toContainText("closed");
});

test("Merged pull request chip", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    forgeItems: copied([
      { number: 12, kind: "pull-request", title: "Add header", state: "merged" },
    ]),
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("#12", "pull-request", 12)}` }],
  });
  await openChat(screen, projectId);
  await expect(message(screen, "see").getByRole("link")).toContainText("merged");
});

test("Unknown forge item", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("#999 Ghost", "issue", 999)}` }],
  });
  await openChat(screen, projectId);
  const chip = message(screen, "see").getByRole("link");
  await expect(chip).toContainText("not found");
  await expect(chip).toContainText("Ghost");
  await expect(chip).toHaveAttribute("href", "https://github.com/acme/chat/issues/999");
});

test("Chip without a copy fills in", async ({ context, screen }) => {
  const { projectId } = await seedChat(screen, {
    forgeItems: [{ number: 7, kind: "issue", title: "Old bug", state: "closed" }],
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("#7 Old bug", "issue", 7)}` }],
  });
  // Held before the server sees it: a stored copy would reach the open chat through its stream.
  const released = Promise.withResolvers<void>();
  await context.route(/\/_app\/remote\/[^/]+\/refreshForgeItems/, async (route) => {
    await released.promise;
    await route.continue();
  });
  await openChat(screen, projectId);
  const chip = message(screen, "see").getByRole("link");
  await expect(chip).toContainText("#7");
  await expect(chip).toContainText("Old bug");
  await expect(chip).not.toContainText("closed");
  released.resolve();
  await expect(chip).toContainText("closed");
});

test("Forge unreachable", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    forge: "unavailable",
    messages: [
      { author: "orchestrator", text: `see ${chipMarkup("#12 Rate limit bug", "issue", 12)}` },
    ],
  });
  await openChat(screen, projectId);
  const chip = message(screen, "see").getByRole("link");
  await expect(chip).toContainText("Rate limit bug");
  await expect(chip).toHaveAttribute("href", "https://github.com/acme/chat/issues/12");
});

type Agent = WebContext["agent"];

/** Keeps, from page load on, the count of plain Tab presses and of pointer presses on a chip. */
async function countChipInput(context: WebContext): Promise<void> {
  await context.addInitScript(() => {
    const counts = { tabs: 0, chipPresses: 0 };
    Reflect.set(window, "__chipInput", counts);
    addEventListener(
      "keydown",
      (event) => {
        const plainTab = Reflect.get(event, "key") === "Tab" && !Reflect.get(event, "shiftKey");
        if (plainTab) counts.tabs += 1;
      },
      true,
    );
    addEventListener(
      "pointerdown",
      (event) => {
        const chip = ':is(button, a):has([role="tooltip"])';
        if (event.target instanceof Element && event.target.closest(chip) !== null) {
          counts.chipPresses += 1;
        }
      },
      true,
    );
  });
}

const chipInput = (screen: WebScreen) =>
  screen.evaluate(
    () => Reflect.get(window, "__chipInput") as { tabs: number; chipPresses: number },
  );

/**
 * Reaches the chip with real key presses and no reliance on focus wrap: move onto it from the
 * Message box, step one element back with Shift+Tab, then step forward with Tab onto it.
 * The page must have `countChipInput`: a chip that was clicked into focus fails here.
 */
async function tabTo(
  screen: WebScreen,
  agent: Agent,
  target: Locator,
  name: string,
): Promise<void> {
  const before = await chipInput(screen);
  await agent.act(
    `Click the Message box, then press Shift+Tab repeatedly until the ${name} chip has focus`,
  );
  await expect(target).toBeFocused();
  await agent.act(
    `Press the key chord Shift+Tab (Tab with Shift held, which moves the focus backwards) exactly once. The focus is expected to leave the ${name} chip`,
  );
  await expect(target).not.toBeFocused();
  await agent.act(
    `Press the Tab key exactly once on the keyboard, sent to whatever has focus now: choose no element for the key press. The focus is expected to return to the ${name} chip`,
  );
  await expect(target).toBeFocused();
  const after = await chipInput(screen);
  expect(after.tabs).toBeGreaterThan(before.tabs);
  expect(after.chipPresses).toBe(0);
}

/** Ends a hover; the Send button is a neutral place in the chat. */
const MOVE_AWAY =
  "Move the pointer off the chip by hovering over the Send button, without clicking";

test("Chip path tooltip on hover and keyboard focus", async ({ agent, context, screen }) => {
  await countChipInput(context);
  const { projectId } = await seedChat(screen, {
    changes: [{ name: INDEX_FIXTURES_CHANGE }],
    messages: [
      {
        author: "orchestrator",
        text: `caps ${chipMarkup("Fixture capability", "capability", FIXTURE_CAPABILITY.id)} and ${chipMarkup("Fixture scenario", "scenario", FIXTURE_SCENARIO.id)}`,
      },
    ],
  });
  await openLoadedChat(screen, projectId);
  const line = message(screen, "caps");
  // A capability has a dialog (clickable chip); a scenario whose id names no requirement has
  // none (disclosure chip).
  for (const [name, path, kind] of [
    ["Fixture capability", FIXTURE_CAPABILITY.path, "capability"],
    ["Fixture scenario", FIXTURE_SCENARIO.path, "scenario"],
  ] as const) {
    const chip = line.getByRole("button", { name, exact: false });
    const tip = chip.getByRole("tooltip");
    await expect(chip).toContainText(kind);
    await expect(tip).toBeHidden();
    await agent.act("Hover over the {name} chip without clicking it", { params: { name } });
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(path);
    await agent.act(MOVE_AWAY);
    await expect(tip).toBeHidden();
    await tabTo(screen, agent, chip, name);
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(path);
    await agent.act("Click the Message box");
    await expect(tip).toBeHidden();
  }
});

test("Disclosure of an unclickable chip", async ({ agent, screen }) => {
  // A scenario whose id names no requirement has no dialog, so its chip only discloses its path.
  const { projectId } = await seedChat(screen, {
    changes: [{ name: INDEX_FIXTURES_CHANGE }],
    messages: [
      {
        author: "orchestrator",
        text: `see ${chipMarkup("Fixture scenario", "scenario", FIXTURE_SCENARIO.id)}`,
      },
    ],
  });
  await openLoadedChat(screen, projectId);
  const chip = message(screen, "see").getByRole("button", /Fixture scenario/);
  const tip = chip.getByRole("tooltip");
  await expect(chip).toHaveAttribute("aria-expanded", "false");
  await expect(tip).toBeHidden();
  await agent.act(
    "Click the Fixture scenario chip in the message once. It is expected to show a tooltip",
  );
  await expect(chip).toHaveAttribute("aria-expanded", "true");
  await expect(tip).toBeVisible();
  // The pinned tooltip stays, so moving away changes nothing that a recording could check.
  await screen.mouse.move(0, 0);
  await expect(tip).toBeVisible();
  await agent.act(
    "Click the Fixture scenario chip in the message once, to unpin the tooltip that it shows now",
  );
  await expect(chip).toHaveAttribute("aria-expanded", "false");
  await agent.act(MOVE_AWAY);
  await expect(chip).toHaveAttribute("aria-expanded", "false");
  await expect(tip).toBeHidden();
});

test("Shaping label opens the Shaping dialog", async ({ agent, screen }) => {
  const title = "Rate limits";
  const { projectId } = await seedChat(screen, {
    shapings: [{ title }],
    messages: [{ author: "orchestrator", text: "the survey is done", thread: `shaping:${title}` }],
  });
  await openLoadedChat(screen, projectId);
  const label = message(screen, "the survey is done").getByRole("button", /^shaping Rate limits/);
  await expect(label).toBeVisible();
  await agent.act(
    "In the conversation, click the shaping Rate limits label above the message the survey is done",
  );
  await expect(screen.getByRole("dialog")).toHaveCount(2);
  const dialog = screen.getByRole("dialog", { name: title, exact: true });
  await expect(dialog.getByRole("list", "Timeline")).toBeVisible();
});

test("Kind with its own related panel", async ({ screen }) => {
  await openPage(screen, "/?d=fixture-related:r1");
  const dialog = chatDialog(screen);
  const work = dialog.getByRole("button", "Work", { exact: false });
  await expect(dialog.getByTestId("fixture-related-panel")).toContainText("Related fixture r1");
  await expect(work).toHaveCount(0);
  // A dialog of a kind without its own panel does have the control, so the zero above means something.
  await openPage(screen, "/?d=fixture:r1");
  await expect(work).toBeVisible();
});

test("Unresolved forge chip label on focus", async ({ agent, context, screen }) => {
  await countChipInput(context);
  const { projectId } = await seedChat(screen, {
    messages: [
      { author: "orchestrator", text: `see ${chipMarkup("Old ticket", "issue", "legacy")}` },
    ],
  });
  await openLoadedChat(screen, projectId);
  const chip = message(screen, "see").getByRole("button", /legacy/);
  const tip = chip.getByRole("tooltip");
  await expect(tip).toBeHidden();
  await tabTo(screen, agent, chip, "legacy");
  await expect(tip).toBeVisible();
  await expect(tip).toHaveText("Old ticket");
  await agent.act("Click the Message box");
  await expect(tip).toBeHidden();
});
