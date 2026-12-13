import type { DomainError, Result, SessionId } from "@livespec/contracts";
import { ok } from "@livespec/contracts";
import { validateBinding, type SessionBinding } from "../domain/binding.ts";

export type SessionTokens = {
  issue(b: SessionBinding): Result<string, DomainError<"invalid-binding">>;
  resolve(token: string): SessionBinding | undefined;
  revoke(sessionId: SessionId): void;
  clear(): void;
};

const TOKEN_BYTES = 32;

const digest = (token: string): string =>
  new Bun.CryptoHasher("sha256").update(token).digest("hex");

export function createSessionTokens(
  deps: { random?: (bytes: Uint8Array) => void } = {},
): SessionTokens {
  const random = deps.random ?? ((bytes: Uint8Array) => void crypto.getRandomValues(bytes));
  const byDigest = new Map<string, SessionBinding>();
  const bySession = new Map<SessionId, string>();

  const revoke = (sessionId: SessionId): void => {
    const key = bySession.get(sessionId);
    if (key !== undefined) byDigest.delete(key);
    bySession.delete(sessionId);
  };

  return {
    issue(b) {
      const valid = validateBinding(b);
      if (!valid.ok) return valid;
      revoke(b.sessionId);
      const bytes = new Uint8Array(TOKEN_BYTES);
      random(bytes);
      const token = Buffer.from(bytes).toString("base64url");
      const key = digest(token);
      byDigest.set(key, { ...b, subject: { ...b.subject } });
      bySession.set(b.sessionId, key);
      return ok(token);
    },
    resolve: (token) => byDigest.get(digest(token)),
    revoke,
    clear() {
      byDigest.clear();
      bySession.clear();
    },
  };
}
