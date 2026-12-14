import type { Clock } from "@livespec/contracts";
import { noopLogger } from "@livespec/contracts/fakes";

export { noopLogger };
export const systemClockForTests: Clock = { now: () => new Date() };
