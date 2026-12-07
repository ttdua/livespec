import { describeClockContract } from "@livespec/contracts/testing";

const shared = new Date(0);

describeClockContract("broken", () => ({ clock: { now: () => shared } }));
