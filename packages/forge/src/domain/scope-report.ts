import type { Connection } from "./account.ts";
import type { ScopeFix } from "./fixes.ts";

export type ScopeReport =
  | { readonly status: "ok" }
  | { readonly status: "missing"; readonly missing: readonly string[]; readonly fix: ScopeFix }
  | { readonly status: "unknown"; readonly reason: string };

/** The last scope report of a connection and when it was taken. */
export type ConnectionScope = { readonly report: ScopeReport; readonly checkedAt: Date };

/** A connection with its last stored scope report, absent when never checked. */
export type ListedConnection = Connection & { readonly scope?: ConnectionScope };
