import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { targetDirectory, validateRequest } from "./targets.ts";
import type { VerifyRunRequest } from "./types.ts";

const REF = { root: "/p", owner: "acme", repo: "app", change: "add-login" };
const req = (over: Partial<VerifyRunRequest> = {}): VerifyRunRequest => ({
  projectId: idOf("project", "p1"),
  changeId: idOf("change", "c1"),
  target: { kind: "change", ref: REF },
  command: "bun test",
  timeoutMs: 1000,
  ...over,
});
const baseReq = (base: string) => req({ target: { kind: "base", ref: REF, base } });
/** An id no parser would accept; the type admits only parsed ids, so the test builds it from JSON. */
const emptyId = <T>(): T => JSON.parse('""');
const code = (r: ReturnType<typeof validateRequest>) => (r.ok ? "ok" : r.error.code);

test("empty or whitespace command is refused", () => {
  expect(code(validateRequest(req({ command: "" })))).toBe("invalid-request");
  expect(code(validateRequest(req({ command: "  \n" })))).toBe("invalid-request");
});

test("timeout must be an integer from 1 to 86 400 000", () => {
  for (const t of [0, 1.5, 86_400_001, Number.NaN]) {
    expect(code(validateRequest(req({ timeoutMs: t })))).toBe("invalid-request");
  }
  expect(code(validateRequest(req({ timeoutMs: 1 })))).toBe("ok");
  expect(code(validateRequest(req({ timeoutMs: 86_400_000 })))).toBe("ok");
});

test("empty ids are refused", () => {
  expect(code(validateRequest(req({ projectId: emptyId() })))).toBe("invalid-request");
  expect(code(validateRequest(req({ changeId: emptyId() })))).toBe("invalid-request");
});

test("invalid names are refused", () => {
  const unit = { kind: "unit", ref: { ...REF, unit: "Form" } } as const;
  expect(code(validateRequest(req({ target: unit })))).toBe("invalid-request");
  const change = { kind: "change", ref: { ...REF, change: "Add" } } as const;
  expect(code(validateRequest(req({ target: change })))).toBe("invalid-request");
  const bu = { kind: "base", ref: REF, unit: "Form", base: "main" } as const;
  expect(code(validateRequest(req({ target: bu })))).toBe("invalid-request");
});

test("owner and repository names are validated", () => {
  for (const bad of ["", "..", "a/b", "x.git", "-x"]) {
    const o = { kind: "change", ref: { ...REF, owner: bad } } as const;
    const r = { kind: "change", ref: { ...REF, repo: bad } } as const;
    expect(code(validateRequest(req({ target: o })))).toBe("invalid-request");
    expect(code(validateRequest(req({ target: r })))).toBe("invalid-request");
  }
});

test("base revisions are validated", () => {
  for (const b of ["", "--output=x", "main:x", "a..b", "ma in", "m\u0001"]) {
    expect(code(validateRequest(baseReq(b)))).toBe("invalid-request");
  }
  for (const b of ["main", "HEAD~1", "origin/main", "v1^"]) {
    expect(code(validateRequest(baseReq(b)))).toBe("ok");
  }
});

test("unit id comes from the target", () => {
  const u = validateRequest(req({ target: { kind: "unit", ref: { ...REF, unit: "form" } } }));
  expect(u.ok && String(u.value.unitId)).toBe("form");
  const b = validateRequest(
    req({ target: { kind: "base", ref: REF, unit: "form", base: "main" } }),
  );
  expect(b.ok && String(b.value.unitId)).toBe("form");
  const c = validateRequest(req());
  expect(c.ok && c.value.unitId).toBeUndefined();
});

test("Unit run uses the unit worktree", () => {
  expect(targetDirectory({ kind: "unit", ref: { ...REF, unit: "form" } })).toBe(
    "/p/acme/app/.worktrees/add-login--form",
  );
  expect(targetDirectory({ kind: "change", ref: REF })).toBe("/p/acme/app/.worktrees/add-login");
});
