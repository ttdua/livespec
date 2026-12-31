import type { WebScreen } from "@e2e-dev/web";
import { expect, type Agent, type Locator } from "e2e";
import { banner, openRequest, radio } from "./requests-dialog.ts";
import { driveRequest, seedRequest } from "./requests-seed.ts";
import { topDialog } from "./timelines-dialog.ts";
import type {
  RequestScenario,
  RequestStep,
} from "../../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";

/** The comment editor of the item a person reads as `label`. */
export const commentBox = (screen: WebScreen, label: string): Locator =>
  topDialog(screen).getByRole("textbox", { name: `Comment on ${label}`, exact: true });

/** The button that opens the comment editor of the item `label`. */
export const commentButton = (screen: WebScreen, label: string): Locator =>
  topDialog(screen).getByRole("button", { name: `Comment on ${label}`, exact: true });

/** Seeds `scenario`; returns its request and how to act on it while the dialog is open. */
export async function seedReview(screen: WebScreen, scenario: RequestScenario) {
  const { projectId, ids } = await seedRequest(screen, scenario);
  const id = ids["request"] ?? "";
  const drive = (step: RequestStep) => driveRequest(screen, { projectId, requestId: id, step });
  return { id, drive };
}

/** Seeds `scenario` and opens its review; `heading` names what the loaded view shows. */
export async function openReview(screen: WebScreen, scenario: RequestScenario, heading: string) {
  const seeded = await seedReview(screen, scenario);
  await openRequest(screen, seeded.id);
  await expect(
    topDialog(screen).getByRole("heading", { name: heading, exact: true }),
  ).toBeVisible();
  return seeded;
}

export async function chooseAnswer(agent: Agent, screen: WebScreen, option: string) {
  await agent.act("Select the {option} radio button only; do not click any button", {
    params: { option },
  });
  await expect(radio(screen, option)).toBeChecked();
}

export async function writeComment(agent: Agent, screen: WebScreen, label: string, text: string) {
  await agent.act("Click the Comment on {label} button, then type {text} into its text box", {
    params: { label, text },
  });
  await expect(commentBox(screen, label)).toHaveValue(text);
}

export async function reloadDialog(agent: Agent, screen: WebScreen) {
  await agent.act("Click the Reload button in the dialog");
  await expect(banner(screen)).toHaveCount(0);
}
