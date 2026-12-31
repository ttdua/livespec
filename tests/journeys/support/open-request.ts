import type { WebScreen } from "@e2e-dev/web";
import { expect } from "e2e";
import { openRequest } from "../../e2e/support/requests-dialog.ts";
import { topDialog } from "../../e2e/support/timelines-dialog.ts";
import { seedRequest, type SeededRequest } from "./seed.ts";
import type { RequestScenario } from "../../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";

/** Seeds `scenario` and opens its request; `heading` waits for what a loaded main view shows. */
export async function openSeeded(
  screen: WebScreen,
  scenario: RequestScenario,
  heading?: string,
): Promise<SeededRequest> {
  const seeded = await seedRequest(screen, scenario);
  await openRequest(screen, seeded.ids["request"] ?? "");
  if (heading !== undefined) {
    await expect(
      topDialog(screen).getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
  }
  return seeded;
}
