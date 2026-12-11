import type { PacksService } from "../server/packs-service.ts";
import { bundledAgentSkills } from "./agent-skills.ts";

/** Installs the bundled packs; idempotent, a pack whose content is unchanged adds no version. */
export async function installBundledPacks(service: Pick<PacksService, "install">): Promise<void> {
  const result = await service.install(await bundledAgentSkills());
  if (!result.ok) throw new Error(`bundled pack agent-skills is invalid: ${result.error.message}`);
}
