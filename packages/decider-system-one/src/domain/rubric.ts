import type { ModelTier } from "@livespec/contracts";

/** Raise on any edit of an instruction or level, and pin the new fingerprint. */
export const RUBRIC_VERSION = 1;

export type Instruction = {
  readonly question: string;
  readonly inspect: readonly string[];
  readonly focus: string;
};

export type Level = {
  readonly what: string;
  readonly not_for: string;
  readonly examples: readonly string[];
};

export type SessionRubric = {
  readonly version: typeof RUBRIC_VERSION;
  readonly tierInstruction: Instruction;
  readonly effortInstruction: Instruction;
  readonly tiers: Readonly<Record<ModelTier, Level>>;
  readonly efforts: Readonly<Record<"low" | "medium" | "high" | "xhigh", Level>>;
};

const INSPECT = ["`work`", "`facts`", "`workProfile`"] as const;

export const SESSION_RUBRIC: SessionRubric = {
  version: RUBRIC_VERSION,
  tierInstruction: {
    question: "Which model tier does this work need?",
    inspect: INSPECT,
    focus:
      "Judge the capability the work needs, in absolute terms, not against any distribution of past work.",
  },
  effortInstruction: {
    question: "How much effort does this work need?",
    inspect: INSPECT,
    focus:
      "Judge the care each step needs, in absolute terms, not against any distribution of past work.",
  },
  tiers: {
    basic: {
      what: "follows a clear pattern already in the repository; mechanical edits",
      not_for: "a change that needs a new design or touches several modules",
      examples: ["rename a field across a module", "add a case next to existing identical cases"],
    },
    broad: {
      what: "an ordinary feature or fix across a few modules, with precedent",
      not_for: "mechanical edits, or work with no precedent in the repository",
      examples: ["add an endpoint like the existing ones", "fix a bug spanning two modules"],
    },
    deep: {
      what: "new design, coordination across many modules, or non-trivial algorithms or concurrency",
      not_for: "a feature with a clear precedent in the repository",
      examples: ["design a new aggregate with its invariants", "fix a race between two writers"],
    },
    frontier: {
      what: "no known solution path, large ambiguity, or correctness very hard to check",
      not_for: "work that is hard only because it is large, but has a known approach",
      examples: [
        "invent a protocol with no reference implementation",
        "debug a failure no one can reproduce",
      ],
    },
  },
  efforts: {
    low: {
      what: "mechanical change with immediate feedback; mistakes are cheap",
      not_for: "work whose mistakes are noticed late or are hard to undo",
      examples: ["fix a typo in a message", "reformat a file"],
    },
    medium: {
      what: "routine work, checked by tests",
      not_for:
        "work with immediate feedback and cheap mistakes, or work where tests cannot catch errors",
      examples: ["add a validated field with tests", "refactor a function under test"],
    },
    high: {
      what: "mistakes are costly or slow to notice: data, security, public API, wide blast radius",
      not_for: "routine work whose tests would catch a mistake at once",
      examples: ["change a database migration", "alter an authentication check"],
    },
    xhigh: {
      what: "irreversible, or the work already failed before",
      not_for: "a first attempt whose mistakes can be reverted",
      examples: ["delete production data", "retry after several failed fix rounds"],
    },
  },
};
