import type { WebScreen } from "@e2e-dev/web";
import { expect, type Locator } from "e2e";
import { openPage } from "../../../e2e/pending.ts";
import { topDialog } from "./timelines-dialog.ts";

/** The "Content changed" banner of the top dialog; a refusal message does not match it. */
export const banner = (screen: WebScreen): Locator =>
  topDialog(screen).getByText("Content changed", { exact: true });

export const radio = (screen: WebScreen, name: string): Locator =>
  topDialog(screen).getByRole("radio", { name, exact: true });

export const answerGroup = (screen: WebScreen): Locator =>
  topDialog(screen).getByRole("radiogroup", { name: "Answer", exact: true });

export const notesBox = (screen: WebScreen): Locator =>
  topDialog(screen).getByRole("textbox", { name: "Notes", exact: true });

export const messageBox = (screen: WebScreen): Locator =>
  topDialog(screen).getByRole("textbox", { name: "Message to the agent", exact: true });

export const submitButton = (screen: WebScreen): Locator =>
  topDialog(screen).getByRole("button", { name: "Submit answer", exact: true });

/** A region of the top dialog: an outcome, `Why now`, `Discussion` and so on. */
export const region = (screen: WebScreen, name: string): Locator =>
  topDialog(screen).getByRole("region", { name, exact: true });

export const discussionList = (screen: WebScreen): Locator =>
  topDialog(screen).getByRole("list", { name: "Discussion", exact: true });

/** The chip of the cited requirement in the evidence of the request. */
export const requirementChip = (screen: WebScreen): Locator =>
  topDialog(screen)
    .getByRole("list", { name: "Evidence", exact: true })
    .getByRole("button", /Per-IP cap/);

/** The ask as the main panel shows it; the dialog's own title comes before it. */
export const ask = (screen: WebScreen): Locator =>
  screen.locator("h2", { within: topDialog(screen) }).last();

/** Opens the request by its deep link and waits until its content is shown. */
export async function openRequest(screen: WebScreen, id: string): Promise<void> {
  await openPage(screen, `/?d=request:${id}`);
  await expect(region(screen, "Why now")).toBeVisible();
}
