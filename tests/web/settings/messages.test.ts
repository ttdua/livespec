import { expect, test } from "bun:test";
import { domainError } from "@livespec/contracts";
import {
  mcpServerIssues,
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
