import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { CAPABILITY_TAGS, OPERATING_TRAITS } from "@livespec/contracts";
import { RUBRIC_VERSION, SESSION_RUBRIC } from "../../src/domain/rubric.ts";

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

/** Rubric version 3, copied verbatim so its fingerprint stays pinned. */
const RUBRIC_V3 = {
  version: 3,
  tierInstruction: RUBRIC_V1.tierInstruction,
  effortInstruction: RUBRIC_V2.effortInstruction,
  modelInstruction: {
    question: "Which candidate fits this work best?",
    inspect: ["`work`", "`facts`", "`workProfile`", "`candidates`", "`tags`"],
    focus:
      "Match the capabilities the work needs, from `workProfile.needs` and what `work` implies, against each candidate's scores, by the meaning of each tag in `tags`. `fit` is the weighted share of the profile's needs a candidate covers. Only the candidates of the tier the work gets are compared, so rank candidates within each tier. `implementerModel` and `reviewerIndependence` are context, not a rule.",
  },
  modePolicies: {
    budget: "the cheapest candidate whose fit covers the work's needs",
    standard: "the best fit; between close fits, the cheaper",
    premium: "the best fit, whatever the cost",
  },
  tags: {
    investigation: "read unfamiliar code, trace behavior, find where things live",
    specification: "requirements, WHEN/THEN scenarios, interfaces and data models",
    planning: "small independent units, each with one Verify",
    writing: "proposals, durable docs, PR descriptions, briefings",
    verification: "check a claim against evidence, refute when wrong",
    backend: "server, domain, APIs",
    frontend: "UI components, state, styling, accessibility",
    data: "schemas, migrations, data transformation",
    infrastructure: "build, CI, packaging, shell and system integration",
    testing: "tests that fail first and prove the behavior",
    debugging: "find the cause of a failure",
    "code-review": "defects, scope violations, lowered standards in a diff",
    "security-review": "vulnerabilities and unsafe patterns",
    "ui-design": "visual and interaction judgement",
    "long-context": "keeps track of large inputs and long sessions",
    "tool-reliability": "calls tools correctly and recovers from tool errors",
    "instruction-following": "does what was asked, within the stated scope",
    speed: "answers quickly",
  },
  tiers: RUBRIC_V1.tiers,
  efforts: RUBRIC_V1.efforts,
  riskThreshold: RUBRIC_V2.riskThreshold,
  risks: RUBRIC_V2.risks,
};

/** Rubric version 4, copied verbatim so its fingerprint stays pinned. */
const RUBRIC_V4 = {
  version: 4,
  tierInstruction: RUBRIC_V1.tierInstruction,
  effortInstruction: {
    question: "How much effort does this work need?",
    inspect: [...V2_INSPECT, "`riskSignals`", "`timeline`", "`triggers`"],
    focus:
      "Judge the care each step needs, in absolute terms, not against any distribution of past work. Judge the care the remaining work needs: let failures and findings in the timeline raise it, and lower it only when the timeline shows the work is simpler than judged.",
  },
  modelInstruction: RUBRIC_V3.modelInstruction,
  modePolicies: RUBRIC_V3.modePolicies,
  tags: RUBRIC_V3.tags,
  tiers: RUBRIC_V3.tiers,
  efforts: RUBRIC_V3.efforts,
  riskThreshold: RUBRIC_V3.riskThreshold,
  risks: RUBRIC_V3.risks,
};

/** Rubric version 5, copied verbatim so its fingerprint stays pinned. */
const RUBRIC_V5 = {
  version: 5,
  tierInstruction: RUBRIC_V4.tierInstruction,
  effortInstruction: RUBRIC_V4.effortInstruction,
  modelInstruction: RUBRIC_V4.modelInstruction,
  modePolicies: RUBRIC_V4.modePolicies,
  tags: RUBRIC_V4.tags,
  tiers: RUBRIC_V4.tiers,
  efforts: RUBRIC_V4.efforts,
  riskThreshold: RUBRIC_V4.riskThreshold,
  risks: {
    irreversible: {
      instructions:
        "Would a mistake in this work be impossible to undo by reverting the code? Inspect `work`, `facts`, `riskSignals`, `timeline` and `triggers`. You see descriptions, signals and path names only, never file contents. Answer from what these fields say the work changes; answer low when no change is described. Judge the whole work, done or remaining, but leave out a part that a later event or trigger says was dropped and will not ship.",
      criteria: {
        true: "if a mistake here were merged and released, reverting the code would not undo its effect: stored data or schema changed, a published contract or format others depend on, or history rewritten",
        false: "a mistake here would be undone by reverting the code",
      },
    },
    security: {
      instructions:
        "Does this work change who can do or see what? Inspect `work`, `facts`, `riskSignals`, `timeline` and `triggers`. You see descriptions, signals and path names only, never file contents. Answer from what these fields say the work changes; answer low when no change is described. Judge the whole work, done or remaining, but leave out a part that a later event or trigger says was dropped and will not ship.",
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
  3: "d6d4bd7fbe5508cf542e54868be84dd9ef495e0aafb33da64e4e1ab49180600c",
  4: "ecd40a2517e8748a4b7fc7a6fc41280dee025913e29acc5ebf97f4269ab80397",
  5: "d1e6f04c965c771417a99ca1163fadf108d3b22b712231a8d19786181cd073fd",
  6: "ffc17ff5114a0f666746873989e008af43edc51668d47a52c6deade4cdd81ddc",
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
  test("version is 6", () => {
    expect(RUBRIC_VERSION).toBe(6);
    expect(SESSION_RUBRIC.version).toBe(6);
  });

  test("version 1 fingerprint stays pinned", () => {
    expect(sha(RUBRIC_V1)).toBe(FINGERPRINTS[1] ?? "");
  });

  test("version 2 fingerprint stays pinned", () => {
    expect(sha(RUBRIC_V2)).toBe(FINGERPRINTS[2] ?? "");
  });

  test("version 3 fingerprint stays pinned", () => {
    expect(sha(RUBRIC_V3)).toBe(FINGERPRINTS[3] ?? "");
  });

  test("versions 2 and 3 keep the version 1 levels", () => {
    expect(RUBRIC_V2.tiers).toEqual(RUBRIC_V1.tiers);
    expect(RUBRIC_V2.efforts).toEqual(RUBRIC_V1.efforts);
    expect(RUBRIC_V3.tiers).toEqual(RUBRIC_V1.tiers);
    expect(RUBRIC_V3.efforts).toEqual(RUBRIC_V1.efforts);
  });

  test("version 4 fingerprint stays pinned", () => {
    expect(sha(RUBRIC_V4)).toBe(FINGERPRINTS[4] ?? "");
  });

  test("version 5 fingerprint stays pinned", () => {
    expect(sha(RUBRIC_V5)).toBe(FINGERPRINTS[5] ?? "");
  });

  test("version 5 changes only the risk instructions", () => {
    const { version: _v, risks, ...rest } = RUBRIC_V5;
    const { version: _v4, risks: risksV4, ...restV4 } = RUBRIC_V4;
    expect(rest).toEqual(restV4);
    expect(risks.irreversible.criteria).toEqual(risksV4.irreversible.criteria);
    expect(risks.security.criteria).toEqual(risksV4.security.criteria);
  });

  test("version 6 changes only the effort focus and the risk instructions", () => {
    const { version: _v, risks, effortInstruction, ...rest } = SESSION_RUBRIC;
    const { version: _v5, risks: risksV5, effortInstruction: effortV5, ...restV5 } = RUBRIC_V5;
    expect(rest).toEqual(restV5);
    expect({ ...effortInstruction, focus: "" }).toEqual({ ...effortV5, focus: "" });
    expect(risks.irreversible.criteria).toEqual(risksV5.irreversible.criteria);
    expect(risks.security.criteria).toEqual(risksV5.security.criteria);
  });

  test("effort focus explains turn events", () => {
    const { focus } = SESSION_RUBRIC.effortInstruction;
    for (const text of [
      "`turn`",
      "the agent's own report",
      "repeated failures",
      "never lower it",
    ]) {
      expect(focus).toContain(text);
    }
  });

  test("the agent's report drops nothing", () => {
    for (const { instructions } of Object.values(SESSION_RUBRIC.risks)) {
      expect(instructions).toContain("the agent's own report");
      expect(instructions).toContain("never that a part was dropped");
    }
  });

  test("risk instructions cover the whole work", () => {
    for (const { instructions } of Object.values(SESSION_RUBRIC.risks)) {
      expect(instructions).toContain("Judge the whole work, done or remaining");
      expect(instructions).toContain("was dropped and will not ship");
    }
  });

  test("risk threshold is 0.7", () => {
    expect(SESSION_RUBRIC.riskThreshold).toBe(0.7);
  });

  test("risk instructions name their inputs and limits", () => {
    for (const risk of Object.values(SESSION_RUBRIC.risks)) {
      for (const word of [
        "`work`",
        "`facts`",
        "`riskSignals`",
        "`timeline`",
        "`triggers`",
        "never",
        "low",
      ]) {
        expect(risk.instructions).toContain(word);
      }
    }
  });

  test("risk criteria are the specified anchors", () => {
    expect(
      Object.fromEntries(Object.entries(SESSION_RUBRIC.risks).map(([k, r]) => [k, r.criteria])),
    ).toEqual(ANCHORS);
  });

  test("tag meanings cover every tag and trait", () => {
    expect(Object.keys(SESSION_RUBRIC.tags).toSorted()).toEqual(
      [...CAPABILITY_TAGS, ...OPERATING_TRAITS].toSorted(),
    );
    expect(SESSION_RUBRIC.tags.data).toBe("schemas, migrations, data transformation");
  });

  test("mode policies", () => {
    expect(SESSION_RUBRIC.modePolicies).toEqual({
      budget: "the cheapest candidate whose fit covers the work's needs",
      standard: "the best fit; between close fits, the cheaper",
      premium: "the best fit, whatever the cost",
    });
  });

  test("model instruction", () => {
    const { inspect, focus } = SESSION_RUBRIC.modelInstruction;
    expect(inspect).toEqual(["`work`", "`facts`", "`workProfile`", "`candidates`", "`tags`"]);
    for (const text of [
      "workProfile.needs",
      "`work`",
      "`tags`",
      "within each tier",
      "implementerModel",
      "reviewerIndependence",
      "not a rule",
    ]) {
      expect(focus).toContain(text);
    }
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
