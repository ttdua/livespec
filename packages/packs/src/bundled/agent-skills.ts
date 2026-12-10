import type { PackSource } from "../server/ports.ts";
import { AGENT_SKILLS_COMMIT, AGENT_SKILLS_FILES } from "./bundled-files.ts";

/** The bundled agent-skills pack, decoded from the embedded files (no runtime file access). */
export async function bundledAgentSkills(): Promise<PackSource> {
  return {
    source: { kind: "bundled" },
    snapshot: {
      revision: AGENT_SKILLS_COMMIT,
      files: AGENT_SKILLS_FILES.map((f) => ({
        path: f.path,
        bytes: Uint8Array.from(Buffer.from(f.data, "base64")),
      })),
    },
  };
}
