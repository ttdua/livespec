import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { whenLoaded } from "../../e2e/pending.ts";
import { openChat } from "./support/chat-dialog.ts";
import { seedChat } from "./support/chat-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

/** Opens the chat and waits for the page to settle, so an agent step records only its own effect. */
async function openLoadedChat(screen: WebScreen, projectId: string) {
  const dialog = await openChat(screen, projectId);
  await whenLoaded(screen);
  return dialog;
}

test("Forge read fails", async ({ agent, screen }) => {
  const { projectId } = await seedChat(screen, { forge: "read-fails", messages: [] });
  const dialog = await openLoadedChat(screen, projectId);
  await agent.act("Type {text} in the Message box", { params: { text: "#" } });
  const picker = dialog.getByRole("listbox", "Issues and pull requests");
  await expect(picker.getByText("Forge unavailable", { exact: false })).toBeVisible();
  await expect(picker.getByText("Forge not connected", { exact: false })).toHaveCount(0);
});

test("The picker lists the results of the typed text", async ({ agent, screen }) => {
  const { projectId } = await seedChat(screen, {
    changes: [{ name: "per-ip-cap", start: true }],
    requests: [{ change: "per-ip-cap", ask: "Define gate (2)", whyNow: "Gate review" }],
    messages: [],
  });
  const dialog = await openLoadedChat(screen, projectId);
  await agent.act("Type {text} in the Message box", { params: { text: "@Def" } });
  const picker = dialog.getByRole("listbox", "References");
  await expect(picker.getByRole("option", /Define gate \(2\)/)).toBeVisible();
  await expect(picker.getByText("No results", { exact: false })).toHaveCount(0);
});
