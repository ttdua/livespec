import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { RUBRIC_VERSION, SESSION_RUBRIC } from "./rubric.ts";

const WHAT = {
  tiers: {
    basic: "follows a clear pattern already in the repository; mechanical edits",
    broad: "an ordinary feature or fix across a few modules, with precedent",
    deep: "new design, coordination across many modules, or non-trivial algorithms or concurrency",
    frontier: "no known solution path, large ambiguity, or correctness very hard to check",
  },
  efforts: {
    low: "mechanical change with immediate feedback; mistakes are cheap",
    medium: "routine work, checked by tests",
    high: "mistakes are costly or slow to notice: data, security, public API, wide blast radius",
    xhigh: "irreversible, or the work already failed before",
  },
} as const;

/** Rubric version 1, copied verbatim so its fingerprint stays pinned. */
const V1_INSPECT = ["`work`", "`facts`", "`workProfile`"];

const RUBRIC_V1 = {
  version: 1,
  tierInstruction: {
    question: "Which model tier does this work need?",
    inspect: V1_INSPECT,
    focus:
      "Judge the capability the work needs, in absolute terms, not against any distribution of past work.",
  },
  effortInstruction: {
    question: "How much effort does this work need?",
    inspect: V1_INSPECT,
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

/** Rubric version 2, copied verbatim so its fingerprint stays pinned. */
const V2_INSPECT = ["`work`", "`facts`", "`workProfile`"];
const V2_RISK_LIMITS =
  "You see descriptions, signals and path names only, never file contents. Answer from what the work says it changes; answer low when the change is not described.";

const RUBRIC_V2 = {
  version: 2,
  tierInstruction: RUBRIC_V1.tierInstruction,
  effortInstruction: {
    question: "How much effort does this work need?",
    inspect: [...V2_INSPECT, "`riskSignals`"],
    focus:
      "Judge the care each step needs, in absolute terms, not against any distribution of past work.",
  },
  tiers: RUBRIC_V1.tiers,
  efforts: RUBRIC_V1.efforts,
  riskThreshold: 0.7,
  risks: {
    irreversible: {
      instructions: `Would a mistake in this work be impossible to undo by reverting the code? Inspect \`work\`, \`facts\` and \`riskSignals\`. ${V2_RISK_LIMITS}`,
      criteria: {
        true: "if a mistake here were merged and released, reverting the code would not undo its effect: stored data or schema changed, a published contract or format others depend on, or history rewritten",
        false: "a mistake here would be undone by reverting the code",
      },
    },
    security: {
      instructions: `Does this work change who can do or see what? Inspect \`work\`, \`facts\` and \`riskSignals\`. ${V2_RISK_LIMITS}`,
      criteria: {
        true: "the work changes who can do or see what: authentication, authorization, secrets, input handling at a trust boundary, or the isolation of what an agent may run",
        false: "the work does not change who can do or see what",
      },
    },
  },
};

const sha = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** One entry per version ever released; never remove an entry. */
const FINGERPRINTS: Record<number, string> = {
  1: "5d91e58894582adab109f12b5330b9c60b8142f2da12ebd6a65928e31936b26b",
  2: "9667061376d63bd19edfe73b6468441f1198c1e0d153ab4138fc2ca161f678a2",
  3: "1d9a1cbc2cc6ef39887364ffa4dfe41f73baaef69b4ad36ead19320759da8da9",
};

const ANCHORS = {
  irreversible: {
    true: "if a mistake here were merged and released, reverting the code would not undo its effect: stored data or schema changed, a published contract or format others depend on, or history rewritten",
    false: "a mistake here would be undone by reverting the code",
  },
  security: {
    true: "the work changes who can do or see what: authentication, authorization, secrets, input handling at a trust boundary, or the isolation of what an agent may run",
    false: "the work does not change who can do or see what",
  },
} as const;

describe("session rubric", () => {
  test("version is 3", () => {
    expect(RUBRIC_VERSION).toBe(3);
    expect(SESSION_RUBRIC.version).toBe(3);
  });

  test("version 1 fingerprint stays pinned", () => {
    expect(sha(RUBRIC_V1)).toBe(FINGERPRINTS[1] ?? "");
  });

  test("version 2 fingerprint stays pinned", () => {
    expect(sha(RUBRIC_V2)).toBe(FINGERPRINTS[2] ?? "");
  });

  test("version 2 and 3 keep the version 1 levels", () => {
    expect(RUBRIC_V2.tiers).toEqual(RUBRIC_V1.tiers);
    expect(RUBRIC_V2.efforts).toEqual(RUBRIC_V1.efforts);
  });

  test("version 3 keeps the version 1 levels and tier instruction", () => {
    expect(SESSION_RUBRIC.tiers).toEqual(RUBRIC_V1.tiers);
    expect(SESSION_RUBRIC.efforts).toEqual(RUBRIC_V1.efforts);
    expect(SESSION_RUBRIC.tierInstruction).toEqual(RUBRIC_V1.tierInstruction);
  });

  test("risk threshold is 0.7", () => {
    expect(SESSION_RUBRIC.riskThreshold).toBe(0.7);
  });

  test("risk instructions name their inputs and limits", () => {
    for (const risk of Object.values(SESSION_RUBRIC.risks)) {
      for (const word of ["`work`", "`facts`", "`riskSignals`", "never", "low"]) {
        expect(risk.instructions).toContain(word);
      }
    }
  });

  test("risk criteria are the specified anchors", () => {
    expect(
      Object.fromEntries(Object.entries(SESSION_RUBRIC.risks).map(([k, r]) => [k, r.criteria])),
    ).toEqual(ANCHORS);
  });

  test("level what texts are the specified ones", () => {
    expect(
      Object.fromEntries(Object.entries(SESSION_RUBRIC.tiers).map(([k, l]) => [k, l.what])),
    ).toEqual(WHAT.tiers);
    expect(
      Object.fromEntries(Object.entries(SESSION_RUBRIC.efforts).map(([k, l]) => [k, l.what])),
    ).toEqual(WHAT.efforts);
  });

  test("every level has not_for and an example", () => {
    for (const level of [
      ...Object.values(SESSION_RUBRIC.tiers),
      ...Object.values(SESSION_RUBRIC.efforts),
    ]) {
      expect(level.not_for.length).toBeGreaterThan(0);
      expect(level.examples.length).toBeGreaterThan(0);
    }
  });

  test("instructions inspect their state fields and state their axis", () => {
    const inspect = ["`work`", "`facts`", "`workProfile`"];
    expect(SESSION_RUBRIC.tierInstruction.inspect).toEqual(inspect);
    expect(SESSION_RUBRIC.effortInstruction.inspect).toEqual([
      ...inspect,
      "`riskSignals`",
      "`timeline`",
      "`triggers`",
    ]);
    expect(SESSION_RUBRIC.effortInstruction.focus).toContain("timeline");
    expect(SESSION_RUBRIC.tierInstruction.focus).toContain("capability");
    expect(SESSION_RUBRIC.effortInstruction.focus).toContain("care");
    expect(SESSION_RUBRIC.tierInstruction.focus).toContain("absolute terms");
    expect(SESSION_RUBRIC.effortInstruction.focus).toContain("absolute terms");
  });

  test("an edit without a version bump changes the fingerprint", () => {
    expect(sha(SESSION_RUBRIC)).toBe(FINGERPRINTS[RUBRIC_VERSION] ?? "");
  });
});
