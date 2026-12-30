import { renderDataBlock } from "@livespec/prompts";
import type { LoopFinding } from "../domain/facts.ts";

/** `text` as one line: every run of white space or control characters becomes a space. */
export const oneLine = (text: string): string => text.replace(/[\s\p{Cc}]+/gu, " ").trim();

/** What names a finding: its id, severity, title and location. */
export function findingHead(f: LoopFinding): string {
  return [`Finding ${f.id} (${f.severity}): ${f.title}`, `Location: ${f.location}`].join("\n");
}

/** What a finding says: its evidence, suggested fix and disposition. */
export function findingDetail(f: LoopFinding): string {
  return [
    `Evidence: ${f.evidence}`,
    `Suggested fix: ${f.fix}`,
    ...(f.disposition === undefined ? [] : [`Disposition: ${f.disposition}`]),
  ].join("\n");
}

/** A finding as the content of a data block. */
export const findingText = (f: LoopFinding): string => `${findingHead(f)}\n${findingDetail(f)}`;

/** `head`, followed by `content` as a data block. */
export const withData = (head: string, source: string, content: string): string =>
  `${head}\n\n${renderDataBlock({ source, content })}`;
