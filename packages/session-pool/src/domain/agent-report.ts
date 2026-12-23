import { TIMELINE_REPORT_MAX_CHARS } from "@livespec/contracts";
import { withoutFences } from "./fences.ts";
import { withoutSecrets } from "./known-secrets.ts";
import type { AgentReport } from "./turn-record.ts";

/** What is removed from a message: known secrets are replaced, token formats go to `scrub`. */
export type ReportFilter = {
  readonly secrets: readonly string[];
  readonly scrub: (text: string) => string;
};

function tokenWords(message: string, scrub: ReportFilter["scrub"]): readonly string[] {
  return message.split(/[\s`~]+/).filter((word) => scrub(word) !== word);
}

function cutReport(text: string): AgentReport {
  if (text.length <= TIMELINE_REPORT_MAX_CHARS) return { text, cut: false };
  const head = text.slice(0, TIMELINE_REPORT_MAX_CHARS);
  return { text: head.replace(/[\uD800-\uDBFF]$/, ""), cut: true };
}

/**
 * Filters a complete message into a turn's report: known secrets and parts of them at either edge,
 * fenced blocks and token formats are removed, whitespace is collapsed and the text is cut to
 * `TIMELINE_REPORT_MAX_CHARS`. A word that `scrub` changes on its own is removed like a known
 * secret. `report` is absent when no text is left; `fenceOpen` is true when the message leaves a
 * fenced block open.
 */
export function agentReport(
  message: string,
  filter: ReportFilter,
): { readonly report?: AgentReport; readonly fenceOpen: boolean } {
  const secrets = [...filter.secrets, ...tokenWords(message, filter.scrub)];
  const unfenced = withoutFences(withoutSecrets(message, secrets));
  const text = filter.scrub(unfenced.text).replace(/\s+/g, " ").trim();
  if (text === "") return { fenceOpen: unfenced.open };
  return { report: cutReport(text), fenceOpen: unfenced.open };
}
