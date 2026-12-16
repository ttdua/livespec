import type { ModelTier } from "@livespec/contracts";

/** Raise on any edit of an instruction or level, and pin the new fingerprint. */
export const RUBRIC_VERSION = 3;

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

export type RiskQuestion = "irreversible" | "security";

export type RiskCriteria = {
  readonly instructions: string;
  readonly criteria: { readonly true: string; readonly false: string };
};

export type SessionRubric = {
  readonly version: typeof RUBRIC_VERSION;
  readonly tierInstruction: Instruction;
  readonly effortInstruction: Instruction;
  readonly tiers: Readonly<Record<ModelTier, Level>>;
  readonly efforts: Readonly<Record<"low" | "medium" | "high" | "xhigh", Level>>;
  /** Probability strictly above which a risk answer counts as risky; never stored. */
  readonly riskThreshold: number;
  readonly risks: Readonly<Record<RiskQuestion, RiskCriteria>>;
};

const INSPECT = ["`work`", "`facts`", "`workProfile`"] as const;

const RISK_LIMITS =
  "You see descriptions, signals and path names only, never file contents. Answer from what the work says it changes; answer low when the change is not described.";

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
    inspect: [...INSPECT, "`riskSignals`", "`timeline`", "`triggers`"],
    focus:
      "Judge the care each step needs, in absolute terms, not against any distribution of past work. Judge the care the remaining work needs: let failures and findings in the timeline raise it, and lower it only when the timeline shows the work is simpler than judged.",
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
  riskThreshold: 0.7,
  risks: {
    irreversible: {
      instructions: `Would a mistake in this work be impossible to undo by reverting the code? Inspect \`work\`, \`facts\` and \`riskSignals\`. ${RISK_LIMITS}`,
      criteria: {
        true: "if a mistake here were merged and released, reverting the code would not undo its effect: stored data or schema changed, a published contract or format others depend on, or history rewritten",
        false: "a mistake here would be undone by reverting the code",
      },
    },
    security: {
      instructions: `Does this work change who can do or see what? Inspect \`work\`, \`facts\` and \`riskSignals\`. ${RISK_LIMITS}`,
      criteria: {
        true: "the work changes who can do or see what: authentication, authorization, secrets, input handling at a trust boundary, or the isolation of what an agent may run",
        false: "the work does not change who can do or see what",
      },
    },
  },
};
