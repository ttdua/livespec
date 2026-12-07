import { domainError, err } from "@livespec/contracts";
import type { Async, Clock, ForgeErrorCode, Logger } from "@livespec/contracts";
import type { AccountRef, Connection } from "../domain/account.ts";
import type { KnownTokens } from "../domain/known-tokens.ts";
import type { GhCli, TeaLogins } from "../ports.ts";
import { readToken } from "./token-reader.ts";

export const TOKEN_TTL_MS = 300_000;

export interface TokenSource {
  /** Cached for the TTL; concurrent callers share one read. */
  token(c: Connection): Async<string, ForgeErrorCode>;
  /** Always reads, and replaces the cache entry. */
  fresh(c: Connection): Async<string, ForgeErrorCode>;
  clear(): void;
}

type Result = Awaited<Async<string, ForgeErrorCode>>;
type Entry = {
  readonly generation: number;
  token?: string;
  readAt?: number;
  pending?: Promise<Result>;
};

export function createTokenSource(d: {
  gh: GhCli;
  tea: TeaLogins;
  clock: Clock;
  logger: Logger;
  knownTokens: KnownTokens;
  ttlMs?: number;
}): TokenSource {
  const ttl = d.ttlMs ?? TOKEN_TTL_MS;
  const cache = new Map<AccountRef, Entry>();
  let generation = 0;

  function read(c: Connection): Promise<Result> {
    const entry: Entry = { generation: ++generation };
    cache.set(c.ref, entry);
    const pending = readToken(d, c).then(onResult, onBrokenContract);
    entry.pending = pending;
    return pending;

    function onBrokenContract(): Result {
      // The adapter broke its Result contract; drop the entry so the next call re-reads.
      if (cache.get(c.ref)?.generation === entry.generation) cache.delete(c.ref);
      d.logger.debug("forge token read", { ref: c.ref, outcome: "unavailable" });
      return err(domainError("unavailable", "Token read failed unexpectedly"));
    }

    function onResult(result: Result): Result {
      // A read that was replaced or cleared meanwhile must not touch the cache.
      const current = cache.get(c.ref)?.generation === entry.generation;
      if (result.ok) {
        d.knownTokens.add(result.value);
        if (current) {
          entry.token = result.value;
          entry.readAt = d.clock.now().getTime();
          delete entry.pending;
        }
      } else if (current) {
        cache.delete(c.ref);
      }
      d.logger.debug("forge token read", {
        ref: c.ref,
        outcome: result.ok ? "ok" : result.error.code,
      });
      return result;
    }
  }

  return {
    async token(c) {
      const entry = cache.get(c.ref);
      if (entry?.token !== undefined && entry.readAt !== undefined) {
        if (d.clock.now().getTime() - entry.readAt < ttl) {
          return { ok: true, value: entry.token };
        }
      } else if (entry?.pending !== undefined) {
        return entry.pending;
      }
      return read(c);
    },
    fresh: (c) => read(c),
    clear() {
      cache.clear();
      d.knownTokens.clear();
    },
  };
}
