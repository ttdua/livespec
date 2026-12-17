import { composerNodes } from "./domain/composer-nodes.ts";

/**
 * DOM side of the composer's editable text. The stored text maps to nodes of three shapes: text
 * nodes, `<br>` (a line break; a `data-sentinel` one only keeps a trailing break visible) and
 * atomic chip elements carrying their stored syntax in `data-raw`. No `innerHTML` anywhere.
 */

const CHIP_CLASS =
  "mx-0.5 inline-flex max-w-full items-center rounded-md border bg-muted px-1.5 py-0.5 align-baseline text-sm select-all";

const isElement = (node: Node): node is HTMLElement => node instanceof HTMLElement;
const isChip = (node: Node): boolean => isElement(node) && node.dataset["raw"] !== undefined;
const isLeaf = (node: Node): boolean =>
  node.nodeType === Node.TEXT_NODE || node.nodeName === "BR" || isChip(node);

/** Characters of the stored text that `node` stands for. */
function lengthOf(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue?.length ?? 0;
  if (!isElement(node)) return 0;
  if (node.dataset["raw"] !== undefined) return node.dataset["raw"].length;
  if (node.nodeName === "BR") return node.dataset["sentinel"] === undefined ? 1 : 0;
  return Array.from(node.childNodes).reduce((sum, child) => sum + lengthOf(child), 0);
}

function leaves(root: Node): Node[] {
  return Array.from(root.childNodes).flatMap((child) => (isLeaf(child) ? [child] : leaves(child)));
}

/** The stored text the editor shows. */
export function serialize(root: HTMLElement): string {
  return leaves(root)
    .map((leaf) => {
      if (leaf.nodeType === Node.TEXT_NODE) return leaf.nodeValue ?? "";
      if (!isElement(leaf)) return "";
      if (leaf.dataset["raw"] !== undefined) return leaf.dataset["raw"];
      return leaf.dataset["sentinel"] === undefined ? "\n" : "";
    })
    .join("");
}

/** Shows `text`: replaces the children of `root`. */
export function render(root: HTMLElement, text: string): void {
  const nodes = composerNodes(text).map((node) => {
    if (node.kind === "text") return document.createTextNode(node.text);
    if (node.kind === "br") return document.createElement("br");
    const chip = document.createElement("span");
    chip.className = CHIP_CLASS;
    chip.contentEditable = "false";
    chip.dataset["raw"] = node.raw;
    chip.textContent = node.label;
    return chip;
  });
  if (text.endsWith("\n")) {
    const sentinel = document.createElement("br");
    sentinel.dataset["sentinel"] = "";
    nodes.push(sentinel);
  }
  root.replaceChildren(...nodes);
}

/** Offset into the stored text of the DOM position (`node`, `offset`); a position inside a chip counts as after it. */
function offsetOf(root: HTMLElement, position: Node, offset: number): number {
  const chip = position.parentElement?.closest("[data-raw]") ?? null;
  const index =
    chip === null
      ? offset
      : chip.parentNode === null
        ? 0
        : Array.from(chip.parentNode.childNodes).indexOf(chip) + 1;
  const container = chip === null ? position : chip.parentNode;
  if (container === null) return 0;
  let total = 0;
  const reach = (current: Node): boolean => {
    if (current === container) {
      if (current.nodeType === Node.TEXT_NODE) total += index;
      else
        for (const child of Array.from(current.childNodes).slice(0, index))
          total += lengthOf(child);
      return true;
    }
    if (isLeaf(current)) {
      total += lengthOf(current);
      return false;
    }
    return Array.from(current.childNodes).some(reach);
  };
  reach(root);
  return total;
}

/** The selection as offsets into the stored text; a collapsed one at the end when there is none in `root`. */
export function selectionOffsets(root: HTMLElement): { start: number; end: number } {
  const selection = document.getSelection();
  const { anchorNode, focusNode } = selection ?? {};
  if (
    selection === null ||
    anchorNode === null ||
    anchorNode === undefined ||
    focusNode === null ||
    focusNode === undefined ||
    !root.contains(anchorNode) ||
    !root.contains(focusNode)
  ) {
    const end = serialize(root).length;
    return { start: end, end };
  }
  const a = offsetOf(root, anchorNode, selection.anchorOffset);
  const f = offsetOf(root, focusNode, selection.focusOffset);
  return { start: Math.min(a, f), end: Math.max(a, f) };
}

/** The caret as an offset into the stored text. */
export const caretOffset = (root: HTMLElement): number => selectionOffsets(root).end;

/** Puts the caret at `offset` of the stored text. */
export function placeCaret(root: HTMLElement, offset: number): void {
  const range = document.createRange();
  let remaining = offset;
  let placed = false;
  for (const leaf of leaves(root)) {
    const length = lengthOf(leaf);
    if (leaf.nodeType === Node.TEXT_NODE && remaining <= length) {
      range.setStart(leaf, remaining);
      placed = true;
      break;
    }
    if (leaf.nodeType !== Node.TEXT_NODE && remaining <= 0) {
      range.setStartBefore(leaf);
      placed = true;
      break;
    }
    remaining -= length;
  }
  if (!placed) range.setStart(root, root.childNodes.length);
  range.collapse(true);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}
