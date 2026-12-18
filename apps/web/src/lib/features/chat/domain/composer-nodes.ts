import { extractChips } from "@livespec/references";

/** What the editable composer shows for a stored text: plain text, a line break, or an atomic chip. */
export type ComposerNode =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "br" }
  | { readonly kind: "chip"; readonly label: string; readonly raw: string };

function plainNodes(text: string): ComposerNode[] {
  return text.split("\n").flatMap((line, i): ComposerNode[] => {
    const lineNodes: ComposerNode[] = line === "" ? [] : [{ kind: "text", text: line }];
    return i === 0 ? lineNodes : [{ kind: "br" }, ...lineNodes];
  });
}

/** Splits a stored text into the nodes of the editor; `nodeLength` of each sums to the text length. */
export function composerNodes(text: string): readonly ComposerNode[] {
  const nodes: ComposerNode[] = [];
  let at = 0;
  for (const chip of extractChips(text)) {
    nodes.push(...plainNodes(text.slice(at, chip.start)));
    nodes.push({ kind: "chip", label: chip.label, raw: text.slice(chip.start, chip.end) });
    at = chip.end;
  }
  nodes.push(...plainNodes(text.slice(at)));
  return nodes;
}

/** Characters of the stored text a node stands for. */
export const nodeLength = (node: ComposerNode): number =>
  node.kind === "text" ? node.text.length : node.kind === "br" ? 1 : node.raw.length;
