import { TIMELINE_REPORT_MAX_CHARS } from "@livespec/contracts";
import { withoutFences } from "./fences.ts";
import type { AgentReport } from "./turn-record.ts";

const SECRET_PART_MIN_CHARS = 4;

/** What is removed from a message: known secrets by `mask`, token formats by `scrub`. */
export type ReportFilter = {
  readonly secrets: readonly string[];
  readonly mask: (text: string, secrets: readonly string[]) => string;
  readonly scrub: (text: string) => string;
};

function longestPart(
  secrets: readonly string[],
  found: (secret: string, length: number) => boolean,
): number {
  let longest = 0;
  for (const secret of secrets) {
    const floor = Math.max(SECRET_PART_MIN_CHARS, longest + 1);
    for (let length = secret.length - 1; length >= floor; length--) {
      if (!found(secret, length)) continue;
      longest = length;
      break;
    }
  }
  return longest;
}

function withoutPartAtEnd(text: string, secrets: readonly string[]): string {
  let kept = text;
  for (const edged of [text, text.trimEnd()]) {
    const part = longestPart(secrets, (secret, length) => edged.endsWith(secret.slice(0, length)));
    if (part > 0) kept = edged.slice(0, Math.min(kept.length, edged.length - part));
  }
  return kept;
}

function withoutPartAtStart(text: string, secrets: readonly string[]): string {
  let kept = text;
  for (const edged of [text, text.trimStart()]) {
    const part = longestPart(secrets, (secret, length) => edged.startsWith(secret.slice(-length)));
    if (part > 0) kept = edged.slice(Math.max(part, edged.length - kept.length));
  }
  return kept;
}

function cutReport(text: string): AgentReport {
  if (text.length <= TIMELINE_REPORT_MAX_CHARS) return { text, cut: false };
  const head = text.slice(0, TIMELINE_REPORT_MAX_CHARS);
  return { text: head.replace(/[\uD800-\uDBFF]$/, ""), cut: true };
}

/**
 * Filters a complete message into a turn's report: known secrets and parts of them at either edge,
 * fenced blocks and token formats are removed, whitespace is collapsed and the text is cut to
 * `TIMELINE_REPORT_MAX_CHARS`. `report` is absent when no text is left; `fenceOpen` is true when
 * the message leaves a fenced block open.
 */
export function agentReport(
  message: string,
  filter: ReportFilter,
): { readonly report?: AgentReport; readonly fenceOpen: boolean } {
  const masked = filter.mask(message, filter.secrets);
  const whole = withoutPartAtStart(withoutPartAtEnd(masked, filter.secrets), filter.secrets);
  const unfenced = withoutFences(whole);
  const text = filter.scrub(unfenced.text).replace(/\s+/g, " ").trim();
  if (text === "") return { fenceOpen: unfenced.open };
  return { report: cutReport(text), fenceOpen: unfenced.open };
}
