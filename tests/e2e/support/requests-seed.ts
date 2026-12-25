import type { WebScreen } from "@e2e-dev/web";
import * as v from "valibot";
import type {
  RequestScenario,
  RequestStep,
} from "../../../apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts";
import { seed } from "./remote-bridge.ts";

const seededRequestSchema = v.object({
  projectId: v.string(),
  ids: v.record(v.string(), v.string()),
});

export type SeededRequest = v.InferOutput<typeof seededRequestSchema>;

/** Seeds one stored request scenario; `ids` holds `request` and `per-ip-cap`. */
export async function seedRequest(
  screen: WebScreen,
  scenario: RequestScenario,
): Promise<SeededRequest> {
  return v.parse(seededRequestSchema, await seed(screen, "seedRequest", { scenario }));
}

/** Acts on the seeded request while its dialog is open; stored when this resolves. */
export async function driveRequest(
  screen: WebScreen,
  input: { projectId: string; requestId: string; step: RequestStep },
): Promise<void> {
  await seed(screen, "driveRequest", input);
}
