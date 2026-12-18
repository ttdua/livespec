import type { Survey } from "./survey.ts";

export type RenderBlock = (b: { readonly source: string; readonly content: string }) => string;

const count = (n: number): string => `${n} ${n === 1 ? "finding" : "findings"}`;

/** Text of the result Input; scout-written text only appears inside the data block. */
export function resultInputText(survey: Survey, renderBlock: RenderBlock): string {
  const { state } = survey;
  const header = `Scout result ref:session/${survey.id}@${survey.version} (${state.kind}, ${count(survey.findings.length)})`;
  if (state.kind === "abandoned") return `${header}\nThe scout stopped without a result.`;
  if (state.kind === "open") return header;
  const points = state.result.openPoints.map((p) => `- ${p}`);
  const content = [state.result.summary, ...points].join("\n");
  return `${header}\n${renderBlock({ source: "scout-result", content })}`;
}
