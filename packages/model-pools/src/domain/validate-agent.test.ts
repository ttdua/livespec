import { describe, expect, test } from "bun:test";
import { idOf, type Result } from "@livespec/contracts";
import type { InvalidAgent } from "./issues.ts";
import { validateAgentPatch, validateNewAgent } from "./validate-agent.ts";
import type { WorkerAgent } from "./values.ts";

const VALID = { id: "pi", command: "pi-acp", skillDelivery: "flag", sessionLimit: 6 };

function value<T>(r: Result<T, InvalidAgent>): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.error.message}`);
  return r.value;
}

function issuePaths(r: Result<WorkerAgent, InvalidAgent>): string[] {
  return r.ok ? [] : r.error.details.issues.map((i) => i.path);
}

/** Tests pass deliberately wrong `args`; the type admits only string arrays. */
const wrongArgs = (value: unknown): string[] => JSON.parse(JSON.stringify(value));

describe("validateNewAgent", () => {
  test("reserved id is refused", () => {
    const r = validateNewAgent({ ...VALID, id: "pi-ai" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.code).toBe("invalid-agent");
    expect(issuePaths(r)).toContain("id");
  });

  test("invalid fields are refused with their paths", () => {
    const r = validateNewAgent({ ...VALID, command: "", skillDelivery: "copy", sessionLimit: 0 });
    expect(issuePaths(r)).toEqual(
      expect.arrayContaining(["command", "skillDelivery", "sessionLimit"]),
    );
  });

  test("stored args are a copy of the caller's array", () => {
    const args = ["--verbose"];
    const agent = value(validateNewAgent({ ...VALID, args }));
    args.push("--extra");
    expect(agent.args).toEqual(["--verbose"]);
  });

  test("valid agent gets default args and enabled", () => {
    const agent = value(validateNewAgent(VALID));
    expect(agent.id).toBe(idOf("agent", "pi"));
    expect(agent.args).toEqual([]);
    expect(agent.enabled).toBe(true);
    expect(agent.skillDelivery).toBe("flag");
  });
});

describe("validateAgentPatch", () => {
  test("limit and arguments are patched", () => {
    const agent = value(validateNewAgent(VALID));
    const next = value(validateAgentPatch(agent, { sessionLimit: 4, args: ["--verbose"] }));
    expect(next.sessionLimit).toBe(4);
    expect(next.args).toEqual(["--verbose"]);
    expect(next.command).toBe("pi-acp");
  });

  test("non-array args are refused with path args, not spread", () => {
    for (const args of ["abc", 5, {}]) {
      const r = validateNewAgent({ ...VALID, args: wrongArgs(args) });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error.code).toBe("invalid-agent");
      expect(issuePaths(r)).toEqual(["args"]);
    }
  });

  test("invalid patch is refused with its path", () => {
    const agent = value(validateNewAgent(VALID));
    const r = validateAgentPatch(agent, { sessionLimit: 0 });
    expect(!r.ok && r.error.code).toBe("invalid-agent");
    expect(issuePaths(r)).toContain("sessionLimit");
  });

  test("non-array patch args are refused with path args, not spread", () => {
    const agent = value(validateNewAgent(VALID));
    for (const args of ["abc", 5, {}]) {
      const r = validateAgentPatch(agent, { args: wrongArgs(args) });
      expect(!r.ok && r.error.code).toBe("invalid-agent");
      expect(issuePaths(r)).toEqual(["args"]);
    }
  });

  test("stored patch args are a copy of the caller's array", () => {
    const agent = value(validateNewAgent(VALID));
    const args = ["--verbose"];
    const next = value(validateAgentPatch(agent, { args }));
    args.push("--extra");
    expect(next.args).toEqual(["--verbose"]);
  });
});
