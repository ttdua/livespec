import { expect, test } from "bun:test";
import {
  daemonVariables,
  denialText,
  headerLines,
  limitText,
  shortHash,
  updateLines,
} from "../../../apps/web/src/lib/features/settings/domain/format.ts";
import {
  issuesFor,
  rootIssues,
} from "../../../apps/web/src/lib/features/settings/domain/issues.ts";

const NONE = { added: [], updated: [], unchanged: [], orphaned: [], restored: [] };

test("an update that changes nothing says Already up to date.", () => {
  expect(updateLines({ ...NONE, status: "already-up-to-date" })).toEqual(["Already up to date."]);
});

test("an update lists added, updated, orphaned and restored names", () => {
  const lines = updateLines({ ...NONE, status: "updated", updated: ["a", "b"], restored: ["c"] });
  expect(lines).toEqual(["Updated: a, b", "Restored: c"]);
});

test("limits show the selection or the all-text", () => {
  expect(limitText(null, "All roles")).toBe("All roles");
  expect(limitText(["main", "reviewer"], "All roles")).toBe("main, reviewer");
});

test("a denial text names the roles or Allowed", () => {
  expect(denialText(null)).toBe("Allowed");
  expect(denialText("all")).toBe("Denied for all roles");
  expect(denialText(["reviewer"])).toBe("Denied for reviewer");
});

test("a content hash is shown by its 12-character prefix", () => {
  expect(shortHash("0123456789abcdef0123")).toBe("0123456789ab");
});

test("headers are listed one Name: value per line", () => {
  expect(headerLines({ A: "1", B: "2" })).toBe("A: 1\nB: 2");
});

test("only LIVESPEC_ variable lines are daemon variables", () => {
  expect(daemonVariables("DOCS_TOKEN\n LIVESPEC_TELEMETRY_DSN \r\nX")).toEqual([
    "LIVESPEC_TELEMETRY_DSN",
  ]);
});

test("issues are split into field issues and form-level ones", () => {
  const issues = [
    { message: "form", path: [] },
    { message: "cmd", path: ["command"] },
    { message: "hdr", path: ["headers", "X"] },
  ];
  expect(rootIssues(issues).map((i) => i.message)).toEqual(["form"]);
  expect(issuesFor(issues, "headers").map((i) => i.message)).toEqual(["hdr"]);
  expect(issuesFor(undefined, "x")).toEqual([]);
});
