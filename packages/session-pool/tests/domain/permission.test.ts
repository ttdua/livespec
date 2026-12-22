import { describe, expect, test } from "bun:test";
import type { SessionRole } from "@livespec/contracts";
import { decidePermission } from "../../src/domain/permission.ts";

const base = (o: { role?: SessionRole; toolKind?: string; locations?: readonly string[] }) => ({
  role: o.role ?? "implementer",
  cwd: "/w",
  toolKind: o.toolKind ?? "edit",
  locations: o.locations ?? ["/w/src/a.ts"],
});

describe("Permission policy", () => {
  test("write inside the worktree is allowed", () => {
    expect(decidePermission(base({}))).toEqual({ decision: "allowed", reason: "inside-worktree" });
  });
  test("write outside the worktree is denied", () => {
    expect(decidePermission(base({ locations: ["/etc/hosts"] }))).toEqual({
      decision: "denied",
      reason: "outside-worktree",
    });
  });
  test("a sibling directory with the same prefix is outside", () => {
    expect(decidePermission(base({ locations: ["/w2/a"] })).reason).toBe("outside-worktree");
  });
  test("dot-dot escapes the worktree", () => {
    expect(decidePermission(base({ locations: ["/w/../x"] })).reason).toBe("outside-worktree");
  });
  test("dot-dot that stays inside is allowed", () => {
    expect(decidePermission(base({ locations: ["/w/a/../b"] })).decision).toBe("allowed");
  });
  test("a relative location is outside", () => {
    expect(decidePermission(base({ locations: ["a.ts"] })).reason).toBe("outside-worktree");
  });
  test("every location must be inside", () => {
    expect(decidePermission(base({ locations: ["/w/a", "/x"] })).reason).toBe("outside-worktree");
  });
  test.each(["shaping", "scout", "reviewer", "verifier"] as const)(
    "%s cannot edit, delete or move",
    (role) => {
      for (const toolKind of ["edit", "delete", "move"]) {
        expect(decidePermission(base({ role, toolKind })).reason).toBe("role-read-only");
      }
    },
  );
  test("a read-only role may read inside the worktree", () => {
    expect(decidePermission(base({ role: "reviewer", toolKind: "read" })).decision).toBe("allowed");
  });
  test("first failing reason wins", () => {
    expect(decidePermission(base({ role: "reviewer", locations: ["/etc/hosts"] })).reason).toBe(
      "outside-worktree",
    );
  });
  test("execute without a location is denied", () => {
    expect(decidePermission(base({ toolKind: "execute", locations: [] })).reason).toBe(
      "no-location",
    );
  });
  test("read kind without location is denied", () => {
    expect(decidePermission(base({ toolKind: "read", locations: [] })).decision).toBe("denied");
  });
});
