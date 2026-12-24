import type { Input } from "@livespec/inputs";
import { firstLine } from "./row-parts.ts";
import type { InputView } from "./types.ts";

export const inputView = (input: Input): InputView => ({
  id: input.id,
  class: input.class,
  firstLine: firstLine(input.text) ?? "",
  text: input.text,
  state: input.state,
  ...(input.ackLine === undefined ? {} : { ackLine: input.ackLine }),
  at: input.enqueuedAt.toISOString(),
});
