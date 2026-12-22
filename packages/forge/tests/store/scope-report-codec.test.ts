import { describe, expect, test } from "bun:test";
import type { ScopeReport } from "../../src/domain/scope-report.ts";
import { decodeReport, encodeReport } from "../../src/store/scope-report-codec.ts";

const reports: ScopeReport[] = [
  { status: "ok" },
  {
    status: "missing",
    missing: ["repo"],
    fix: { kind: "command", command: "gh auth refresh -h github.com -u a -s repo" },
  },
  {
    status: "missing",
    missing: ["write:issue"],
    fix: {
      kind: "new-token",
      settingsUrl: "https://git.example/user/settings/applications",
      scopes: ["write:repository", "write:issue"],
      commands: ["tea login delete work"],
    },
  },
  { status: "unknown", reason: "fine-grained token" },
];

describe("scope report codec", () => {
  test.each(reports)("round-trips %#", (report) => {
    expect(decodeReport(encodeReport(report))).toEqual(report);
  });

  test.each([
    "not json",
    "null",
    "42",
    "{}",
    '{"status":"weird"}',
    '{"status":"missing","missing":"repo"}',
    '{"status":"missing","missing":["repo"]}',
    '{"status":"missing","missing":["repo"],"fix":{"kind":"x"}}',
    '{"status":"unknown"}',
    '{"status":"unknown","reason":1}',
  ])("rejects %s", (json) => {
    expect(decodeReport(json)).toBeUndefined();
  });
});
