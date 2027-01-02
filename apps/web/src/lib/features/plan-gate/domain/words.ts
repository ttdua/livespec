import type { BuildMode, Difficulty } from "@livespec/contracts";
import type { Proposer, RunView } from "./types.ts";

export const DIFFICULTY_WORDS: Readonly<Record<Difficulty, string>> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

export const BUILD_MODE_WORDS: Readonly<Record<BuildMode, string>> = {
  inline: "Inline",
  subagent: "Subagent",
};

export const PROPOSER_WORDS: Readonly<Record<Proposer, string>> = {
  "main-agent": "by the agent",
  decider: "by the decider",
  rules: "by the rules",
  user: "by you",
};

const RUN_WORDS: Readonly<Record<RunView["state"], string>> = {
  red: "Red on the base",
  green: "Green on the base: it already passes",
  "cannot-run": "Could not run on the base",
  running: "Still running on the base",
  missing: "Not run on the base",
};

/** The base run in words; every state but `red` is a problem. */
export function runWords({ state, reason }: RunView): Readonly<{ text: string; problem: boolean }> {
  const text = reason === undefined ? RUN_WORDS[state] : `${RUN_WORDS[state]} (${reason})`;
  return { text, problem: state !== "red" };
}
