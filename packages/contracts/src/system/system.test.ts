import { describeClockContract } from "../testing/clock.ts";
import { describeIdGeneratorContract } from "../testing/id-generator.ts";
import { systemClock } from "./clock.ts";
import { systemIdGenerator } from "./id-generator.ts";

describeClockContract("systemClock", () => ({ clock: systemClock }));
describeIdGeneratorContract("systemIdGenerator", () => ({ ids: systemIdGenerator }));
