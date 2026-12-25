import { ManualClock, noopLogger } from "@livespec/contracts/fakes";
import type { RepoRef, Span, SpanAttributes, Tracer } from "@livespec/contracts";
import type { Connection } from "../../src/domain/account.ts";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";
import { markerLine } from "../../src/domain/marker.ts";
import type { TokenSource } from "../../src/services/token-source.ts";
import { ok } from "@livespec/contracts";
import { createGithubForge } from "../../src/github/forge.ts";
import { scriptedFetch, type ScriptedAnswer } from "../rest/test-support.ts";

export const NOW = new Date("2026-10-21T07:00:00Z");
export const REPO: RepoRef = { host: "github.com", owner: "acme", name: "app" };
export const MARKER = markerLine({ user: "bob" });
export const connection: Connection = {
  ref: "github:github.com:bob",
  forge: "github",
  host: "github.com",
  user: "bob",
  connectedAt: NOW,
};

export type RecordedSpan = { name: string; attributes: Record<string, string | number | boolean> };

export function recordingTracer(): Tracer & { spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = [];
  return {
    spans,
    span<T>(name: string, fn: (span: Span) => T, attributes?: SpanAttributes): T {
      const rec: RecordedSpan = { name, attributes: { ...attributes } };
      spans.push(rec);
      return fn({
        setAttribute: (key, value) => {
          rec.attributes[key] = value;
        },
        recordError: () => {},
      });
    },
  };
}

export function setup(
  answers: readonly ScriptedAnswer[],
  options: {
    readonly host?: string;
    readonly freshToken?: string;
    readonly token?: TokenSource["token"];
  } = {},
) {
  const script = scriptedFetch(answers);
  const tracer = recordingTracer();
  const knownTokens = createKnownTokens();
  knownTokens.add("t1");
  const forge = createGithubForge({
    connection: { ...connection, host: options.host ?? connection.host },
    marker: MARKER,
    tokens: {
      token: options.token ?? (async () => ok("t1")),
      fresh: async () => ok(options.freshToken ?? "t1"),
      clear() {},
    },
    knownTokens,
    clock: new ManualClock(NOW),
    logger: noopLogger,
    tracer,
    fetch: script.fetch,
    sleep: async () => {},
  });
  return { forge, tracer, ...script };
}

export const next = (page: number): Record<string, string> => ({
  link: `<https://api.github.com/page?page=${page}>; rel="next"`,
});

/** `n` linked pages: every page but the last carries a `next` link. */
export function pages(n: number, body: (page: number) => unknown): ScriptedAnswer[] {
  return Array.from({ length: n }, (_, i) => ({
    status: 200,
    ...(i < n - 1 ? { headers: next(i + 2) } : {}),
    body: body(i + 1),
  }));
}

export const urlOf = (u: string): URL => new URL(u);
