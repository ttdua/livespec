import { renderDataBlock } from "@livespec/prompts";
import type { LoopFinding } from "../domain/facts.ts";

/** `text` as one line: every run of white space or control characters becomes a space. */
export const oneLine = (text: string): string => text.replace(/[\s\p{Cc}]+/gu, " ").trim();

/** A finding as the content of a data block. */
export function findingText(f: LoopFinding): string {
  return [
    `Finding ${f.id} (${f.severity}): ${f.title}`,
    `Location: ${f.location}`,
    `Evidence: ${f.evidence}`,
    `Suggested fix: ${f.fix}`,
    ...(f.disposition === undefined ? [] : [`Disposition: ${f.disposition}`]),
  ].join("\n");
}

/** `head`, followed by `content` as a data block. */
export const withData = (head: string, source: string, content: string): string =>
  `${head}\n\n${renderDataBlock({ source, content })}`;
