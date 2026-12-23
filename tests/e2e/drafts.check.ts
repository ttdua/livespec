import { beforeEach, test, type WebScreen } from "@e2e-dev/web";
import { expect, type Agent } from "e2e";
import { isRecord } from "@livespec/contracts";
import { getDraft, saveDraft } from "./support/dialogs-seed.ts";
import { resetFixture } from "./support/reset-fixture.ts";
import { whenLoaded } from "../../e2e/pending.ts";
import { openSettled } from "./support/settled-page.ts";

beforeEach(async ({ screen }) => {
  await resetFixture(screen);
});

const top = (screen: WebScreen) => screen.getByRole("dialog").last();

/** Opens the dialog and waits for its form, so an agent step can start. */
async function openForm(screen: WebScreen, path: string): Promise<void> {
  await openSettled(screen, path);
  await expect(top(screen).getByLabel("Notes")).toBeVisible();
}

async function fillDraft(
  agent: Agent,
  screen: WebScreen,
  key: string,
  notes: string,
): Promise<void> {
  await agent.act("Select the Option A radio button and type {notes} into the Notes field", {
    params: { notes },
  });
  await expect(top(screen).getByRole("radio").first()).toBeChecked();
  await expect
    .poll(async () => {
      const draft = await getDraft(screen, key);
      return isRecord(draft) ? draft.notes : undefined;
    })
    .toBe(notes);
}

test("draft survives a reload", async ({ agent, screen }) => {
  await openForm(screen, "/?d=fixture:dr2");
  await fillDraft(agent, screen, "fixture:dr2", "after reload");
  await screen.reload();
  await expect(top(screen).getByLabel("Notes")).toHaveValue("after reload");
});

test("draft in another tab", async ({ agent, context, screen }) => {
  await openForm(screen, "/?d=fixture:dr3");
  await fillDraft(agent, screen, "fixture:dr3", "shared notes");
  const other = await context.newScreen();
  await other.navigate("/?d=fixture:dr3");
  await expect(top(other).getByLabel("Notes")).toHaveValue("shared notes");
});

test("submit clears the draft", async ({ agent, screen }) => {
  await openForm(screen, "/?d=fixture:dr4");
  await fillDraft(agent, screen, "fixture:dr4", "to submit");
  await expect(top(screen).getByRole("radio", { checked: true })).toHaveCount(1);
  await agent.act("Click the Submit button");
  await expect(top(screen).getByLabel("Notes")).toHaveValue("");
  await expect.poll(() => getDraft(screen, "fixture:dr4")).toBeNull();
  await screen.reload();
  await whenLoaded(screen);
  await expect(top(screen).getByLabel("Notes")).toHaveValue("");
  await expect(top(screen).getByRole("radio", { checked: true })).toHaveCount(0);
});

test("oversized draft is rejected", async ({ screen }) => {
  await screen.navigate("/");
  await saveDraft(screen, "fixture:dr5", { notes: "small" });
  await expect(saveDraft(screen, "fixture:dr5", { notes: "x".repeat(70_000) })).rejects.toThrow();
  expect(await getDraft(screen, "fixture:dr5")).toEqual({ notes: "small" });
});

test("malformed draft key is rejected", async ({ screen }) => {
  await screen.navigate("/");
  await expect(saveDraft(screen, "Fixture:", { a: 1 })).rejects.toThrow();
  await expect(saveDraft(screen, "fixture", { a: 1 })).rejects.toThrow();
  expect(await getDraft(screen, "fixture:dr6")).toBeNull();
});
