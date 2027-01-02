import type { WebScreen } from "@e2e-dev/web";
import { expect, type Agent, type Locator } from "e2e";
import { region } from "./requests-dialog.ts";
import { topDialog } from "./timelines-dialog.ts";

type Field = "Difficulty" | "Build mode";

/** The dropdown of one value of the classification of `unit` in a Plan gate. */
export const classificationControl = (screen: WebScreen, field: Field, unit: string): Locator =>
  topDialog(screen).getByRole("combobox", { name: `${field} of ${unit}`, exact: true });

export async function chooseClassification(
  agent: Agent,
  screen: WebScreen,
  { field, unit, option }: { field: Field; unit: string; option: string },
) {
  await agent.act("Choose {option} in the {field} of {unit} dropdown", {
    params: { option, field, unit },
  });
  await expect(classificationControl(screen, field, unit)).toHaveValue(option.toLowerCase());
}

/** Submits the chosen approval and waits for the answered gate. */
export async function submitApproval(agent: Agent, screen: WebScreen) {
  await agent.act("Click the Submit answer button");
  await expect(region(screen, "Answered")).toContainText("Approve");
}
