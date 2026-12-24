import type { WebScreen } from "@e2e-dev/web";
import type {
  PoolModelScore,
  PoolsSeed,
} from "../../../apps/web/src/lib/features/dev-fixture/schemas/pools-seed.ts";
import { seed } from "./remote-bridge.ts";

/** Stores runtimes, worker models, providers and deciders; runtimes are checked by a scripted probe. */
export async function seedPools(screen: WebScreen, pools: PoolsSeed): Promise<void> {
  await seed(screen, "seedPools", { ...pools });
}

/** Scores one worker model as a decider would. */
export async function scorePoolModel(screen: WebScreen, score: PoolModelScore): Promise<void> {
  await seed(screen, "scorePoolModel", { ...score });
}
