import type { SessionId } from "@livespec/contracts";
import { wakes, type Input } from "@livespec/inputs";
import type { PoolCore } from "./context.ts";

/** The queued Inputs of the session that would wake an idle one. */
export async function wakingInputs(core: PoolCore, s: SessionId): Promise<readonly Input[]> {
  const queued = await core.deps.queue.list({ sessionId: s }, { states: ["queued"] });
  return queued.filter((i) => wakes(i.class));
}
