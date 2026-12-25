import { beforeEach, test, type WebContext, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { openPage, whenLoaded } from "../../e2e/pending.ts";
import { chatDialog, chatMessages, chipMarkup, openLoadedChat } from "./support/chat-dialog.ts";
import { chatCalls, chatForgeItem, seedChat } from "./support/chat-seed.ts";
import { failureOf, statusOf } from "./support/remote-bridge.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { seedSpecs } from "./support/specs-seed.ts";
import { remoteNames, trackRemote, untilQuiet } from "./support/tracking.ts";

const REFERENCES_REMOTE = "/src/lib/features/references/remote/references.remote.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const forgeReadsOf = async (screen: WebScreen) => (await chatCalls(screen)).forgeReads;

/**
 * The forge links of the page open nothing, so no request leaves the machine. A note says that one
 * was clicked: a recorded step must change the screen.
 */
async function stayOnThePage(context: WebContext): Promise<void> {
  await context.addInitScript(() => {
    addEventListener(
      "click",
      (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest('a[href^="https://github.com/"]') === null) return;
        event.preventDefault();
        const note = document.createElement("p");
        note.textContent = "Forge link opened";
        document.body.append(note);
      },
      true,
    );
  });
}

test("Refresh carries the chips", async ({ agent, context, screen }) => {
  const repo = "linked-work";
  await seedChat(screen, {
    repo,
    forgeItems: [
      { number: 1, kind: "issue", title: "First issue", state: "open" },
      { number: 2, kind: "issue", title: "Second issue", state: "closed" },
      { number: 3, kind: "pull-request", title: "First pull request", state: "merged" },
    ],
    messages: [],
  });
  const chips = [
    chipMarkup("#1", "issue", 1),
    chipMarkup("#2", "issue", 2),
    chipMarkup("#3", "pull-request", 3),
  ];
  const id = await seedSpecs(screen, repo, [
    { name: "Linked work", text: `It SHALL follow ${chips.join(", ")}.` },
  ]);
  await openPage(screen, `/projects/${id}/specs`);
  await expect(screen.getByRole("button", /rate-limit/)).toBeVisible();
  await agent.act("Click the capability rate-limit");
  await expect(
    screen
      .getByRole("dialog")
      .last()
      .getByRole("button", /Linked work/),
  ).toBeVisible();
  await whenLoaded(screen);
  const tracker = await trackRemote(context);
  const reads = await forgeReadsOf(screen);
  const dialog = screen.getByRole("dialog").last();
  const expectChips = async () => {
    await expect(dialog.getByRole("link", /First issue/)).toContainText("open");
    await expect(dialog.getByRole("link", /Second issue/)).toContainText("closed");
    await expect(dialog.getByRole("link", /First pull request/)).toContainText("merged");
  };
  await agent.act("Click the requirement Linked work in the open dialog");
  await expectChips();
  await untilQuiet(() => tracker.count);
  const sent = remoteNames(tracker);
  expect(sent.filter((n) => n === "resolveForgeItem")).toHaveLength(1);
  expect(sent.filter((n) => n === "refreshForgeItems")).toHaveLength(1);
  expect((await forgeReadsOf(screen)) - reads).toBe(1);
  // Closed and opened again, the chips show the stored copies.
  await agent.act(
    "Click Close once, on the dialog Linked work only. The dialog rate-limit under it stays open",
  );
  await expect(screen.getByRole("link", /First issue/)).toHaveCount(0);
  await agent.act("Click the requirement Linked work in the open dialog");
  await expectChips();
});

test("Unknown project of a refresh", async ({ screen }) => {
  await seedChat(screen, {
    forgeItems: [{ number: 1, kind: "issue", title: "First issue", state: "open" }],
    messages: [],
  });
  const before = await forgeReadsOf(screen);
  const status = await statusOf(screen, REFERENCES_REMOTE, "refreshForgeItems", {
    projectId: "no-such-project",
    items: [{ kind: "issue", number: 1 }],
    force: false,
  });
  expect(status).toBe(404);
  expect(await forgeReadsOf(screen)).toBe(before);
});

test("Too many items", async ({ screen }) => {
  const { projectId } = await seedChat(screen, {
    forgeItems: [{ number: 1, kind: "issue", title: "First issue", state: "open" }],
    messages: [],
  });
  const before = await forgeReadsOf(screen);
  const refreshOf = (count: number) =>
    failureOf(screen, REFERENCES_REMOTE, "refreshForgeItems", {
      projectId,
      items: Array.from({ length: count }, (_, n) => ({ kind: "issue", number: n + 1 })),
      force: false,
    });
  expect(await refreshOf(101)).toMatchObject({ status: 400 });
  expect(await forgeReadsOf(screen)).toBe(before);
});

test("Send with an unreadable forge", async ({ agent, context, screen }) => {
  // The copy is stored before the forge stops answering.
  const { projectId } = await seedChat(screen, {
    forge: "read-fails",
    forgeItems: [
      { number: 12, kind: "issue", title: "Rate limit bug", state: "closed", copy: "open" },
    ],
    messages: [],
  });
  await openLoadedChat(screen, projectId);
  const tracker = await trackRemote(context);
  const before = await forgeReadsOf(screen);
  await agent.act("Type {text} in the Message box", { params: { text: "@is:rate" } });
  await expect(screen.getByRole("listbox", "References")).toBeVisible();
  await agent.act("Choose the issue Rate limit bug in the picker");
  await expect(screen.getByRole("listbox", "References")).toHaveCount(0);
  await agent.act("Press Enter in the Message box");
  const sent = chatMessages(screen).filter({ hasText: "routing…" });
  const chip = sent.getByRole("link", /Rate limit bug/);
  await expect(chip).toContainText("open");
  await expect.poll(() => forgeReadsOf(screen)).toBeGreaterThan(before);
  // The page has what the failed read leads to once it sends nothing more.
  await untilQuiet(() => tracker.count);
  await expect(chip).toContainText("open");
  await expect(chatDialog(screen).getByRole("alert")).toHaveCount(0);
});

test("Return from the forge page", async ({ agent, context, screen }) => {
  await stayOnThePage(context);
  const { projectId } = await seedChat(screen, {
    forgeItems: [
      { number: 12, kind: "issue", title: "Rate limit bug", state: "open", copy: "open" },
    ],
    messages: [{ author: "orchestrator", text: `see ${chipMarkup("#12", "issue", 12)}` }],
  });
  await openLoadedChat(screen, projectId);
  const chip = chatMessages(screen).getByRole("link", /Rate limit bug/);
  await expect(chip).toContainText("open");
  await agent.act(
    "Click the Rate limit bug issue link in the message once. It is expected to only add the note Forge link opened",
  );
  await expect(screen.getByText("Forge link opened")).toBeAttached();
  await chatForgeItem(screen, { projectId, number: 12, state: "closed", load: false });
  await expect(chip).toContainText("open");
  // What the browser does when the user comes back from the tab of the forge.
  await screen.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    return null;
  });
  await expect(chip).toContainText("closed");
});
