import { describe, expect, test } from "bun:test";
import { domainError } from "@livespec/contracts";
import {
  deciderIssues,
  mcpServerIssues,
  modelIssues,
  runtimeIssues,
  SETTINGS_MESSAGES,
  skillSourceIssues,
} from "../../../apps/web/src/lib/features/settings/domain/messages.ts";

const IMPORT_CODES = [
  "unreachable",
  "not-found",
  "too-large",
  "invalid-source",
  "no-skills",
  "invalid-skill",
  "name-taken",
  "source-exists",
] as const;
const MCP_CODES = [
  "invalid-server",
  "name-taken",
  "server-not-found",
  "project-not-found",
  "invalid-setting",
] as const;

test("every import and MCP code the forms use has a message", () => {
  for (const code of [...IMPORT_CODES, ...MCP_CODES, "skill-not-found", "source-not-found"]) {
    if (code === "invalid-skill") continue;
    expect(SETTINGS_MESSAGES[code], code).toBeString();
  }
  expect(SETTINGS_MESSAGES["no-skills"]).toBe("No skills found in this source.");
});

test("invalid-source: outside-roots shows on path, any other reason is generic", () => {
  expect(
    skillSourceIssues(domainError("invalid-source", "x", { reason: "outside-roots" })),
  ).toEqual([{ path: ["path"], message: "The folder must be inside your home folder." }]);
  expect(skillSourceIssues(domainError("invalid-source", "x", { reason: "other" }))).toEqual([
    { path: [], message: "This source cannot be used." },
  ]);
  expect(skillSourceIssues(domainError("invalid-source", "x"))).toEqual([
    { path: [], message: "This source cannot be used." },
  ]);
});

test("invalid-skill lists each file issue", () => {
  const [issue] = skillSourceIssues(
    domainError("invalid-skill", "x", { issues: [{ path: "a/SKILL.md", message: "bad name" }] }),
  );
  expect(issue?.message).toContain("a/SKILL.md: bad name");
});

test("every import code yields exactly one issue", () => {
  for (const code of IMPORT_CODES) {
    expect(skillSourceIssues(domainError(code, "x"))).toHaveLength(1);
  }
  expect(mcpServerIssues(domainError("invalid-setting", "x"))[0]?.path).toEqual([]);
});

test("a model refused by the pool has a readable message", () => {
  expect(SETTINGS_MESSAGES["model-not-in-pool"]).toBe(
    "This model is not in the orchestrator pool.",
  );
});

describe("runtime refusals", () => {
  const scoreIssue = domainError("invalid-model", "x", {
    issues: [{ path: "scores.code-review", message: "must be a number from 0 to 1" }],
  });

  test("a score path addresses the indexed score field, with the fixed text", () => {
    expect(modelIssues(scoreIssue)).toEqual([
      { path: ["scores", "11", "value"], message: "Use a number from 0 to 1." },
    ]);
  });

  test("a refused model limit has the fixed text", () => {
    const error = domainError("invalid-model", "x", {
      issues: [{ path: "sessionLimit", message: "must be an integer of at least 1 or null" }],
    });
    expect(modelIssues(error)).toEqual([
      { path: ["sessionLimit"], message: "Use a whole number of at least 1." },
    ]);
  });

  test("a refused runtime names its fields", () => {
    const error = domainError("invalid-agent", "x", {
      issues: [
        { path: "id", message: "is reserved for the orchestrator" },
        { path: "command", message: "must be a non-empty string" },
        { path: "sessionLimit", message: "must be an integer of at least 1" },
      ],
    });
    expect(runtimeIssues(error, { field: "id", id: "pi-ai" })).toEqual([
      { path: ["id"], message: "is reserved for the orchestrator" },
      { path: ["command"], message: "Enter a command." },
      { path: ["sessionLimit"], message: "Use a whole number of at least 1." },
    ]);
  });

  test.each(["runtime", "id"] as const)("a taken id is refused on %s", (field) => {
    expect(runtimeIssues(domainError("agent-exists", "x"), { field, id: "pi" })).toEqual([
      { path: [field], message: "pi is already added." },
    ]);
  });

  test("a gone runtime or model is a form-level issue", () => {
    expect(runtimeIssues(domainError("agent-not-found", "x"))).toEqual([
      { path: [], message: "This runtime no longer exists.", gone: true },
    ]);
    expect(modelIssues(domainError("model-not-found", "x"))).toEqual([
      { path: [], message: "This model no longer exists.", gone: true },
    ]);
  });
});

describe("decider refusals", () => {
  test("an invalid entry shows on each named field", () => {
    const error = {
      ...domainError("invalid-entry", "x"),
      issues: [{ field: "url", message: "must be HTTPS or a loopback address" }],
    } as const;
    expect(deciderIssues(error)).toEqual([
      { path: ["url"], message: "must be HTTPS or a loopback address" },
    ]);
  });

  test("a taken entry id is refused on id", () => {
    expect(deciderIssues(domainError("entry-exists", "x"))).toEqual([
      { path: ["id"], message: "An entry with this id already exists." },
    ]);
  });

  test("a gone entry is a form-level issue", () => {
    expect(deciderIssues(domainError("not-found", "x"))).toEqual([
      { path: [], message: "This decider no longer exists.", gone: true },
    ]);
  });
});
