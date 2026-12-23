import { describe, expect, spyOn, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { SessionBinding } from "../../src/domain/binding.ts";
import { createSessionTokens } from "../../src/services/session-tokens.ts";

const binding = (over: Partial<SessionBinding> = {}): SessionBinding => ({
  sessionId: idOf("session", "s1"),
  projectId: idOf("project", "p1"),
  subject: { kind: "change", id: idOf("change", "c1") },
  role: "main",
  taskId: "t1",
  ...over,
});

const issue = (tokens: ReturnType<typeof createSessionTokens>, b = binding()): string => {
  const r = tokens.issue(b);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

describe("createSessionTokens", () => {
  test("token resolves to its binding", () => {
    const tokens = createSessionTokens();
    const token = issue(tokens);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(tokens.resolve(token)).toEqual(binding());
  });

  test("revoked and replaced tokens stop working", () => {
    const tokens = createSessionTokens();
    const first = issue(tokens);
    const second = issue(tokens);
    expect(tokens.resolve(first)).toBeUndefined();
    expect(tokens.resolve(second)).toBeDefined();
    tokens.revoke(binding().sessionId);
    expect(tokens.resolve(second)).toBeUndefined();
  });

  test("Clear invalidates every token", () => {
    const tokens = createSessionTokens();
    const first = issue(tokens, binding({ sessionId: idOf("session", "s1") }));
    const second = issue(tokens, binding({ sessionId: idOf("session", "s2") }));
    expect(tokens.resolve(first)).toBeDefined();
    expect(tokens.resolve(second)).toBeDefined();
    tokens.clear();
    expect(tokens.resolve(first)).toBeUndefined();
    expect(tokens.resolve(second)).toBeUndefined();
  });

  test("token of a previous run resolves to nothing", () => {
    const token = issue(createSessionTokens());
    expect(createSessionTokens().resolve(token)).toBeUndefined();
  });

  test("orchestrator gets no token", () => {
    const r = createSessionTokens().issue(binding({ role: "orchestrator" }));
    expect(r.ok ? "ok" : r.error.code).toBe("invalid-binding");
  });

  test("only digests are keys", () => {
    const tokens = createSessionTokens({ random: (bytes) => bytes.fill(1) });
    const token = issue(tokens);
    expect(token.startsWith("AQEB")).toBe(true);
    const digest = new Bun.CryptoHasher("sha256").update(token).digest("hex");
    expect(tokens.resolve(digest)).toBeUndefined();
  });

  test("the token is hashed with SHA-256 before it is kept", () => {
    const tokens = createSessionTokens({ random: (bytes) => bytes.fill(1) });
    const update = spyOn(Bun.CryptoHasher.prototype, "update");
    try {
      const token = issue(tokens);
      expect(update.mock.calls.some(([input]) => input === token)).toBe(true);
    } finally {
      update.mockRestore();
    }
  });

  test("mutating the caller's binding after issue does not change the resolved one", () => {
    const tokens = createSessionTokens();
    const caller = { ...binding(), subject: { ...binding().subject } };
    const token = issue(tokens, caller);
    Object.assign(caller, { taskId: "changed" });
    Object.assign(caller.subject, { id: "other" });
    expect(tokens.resolve(token)).toEqual(binding());
  });
});
