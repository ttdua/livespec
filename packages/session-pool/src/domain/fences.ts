const RUN = /`{3,}|~{3,}/g;
const CLOSING_LINE = /^([\s>]*)(`{3,}|~{3,})\s*$/;
const PREFIX = /^[\s>]*$/;

type Fence = { readonly prefix: string; readonly run: string } | "unclosable";

function openedBy(line: string): { readonly head: string; readonly fence?: Fence } {
  const [first, second] = line.matchAll(RUN);
  if (first === undefined) return { head: line };
  const head = line.slice(0, first.index);
  const closable = second === undefined && PREFIX.test(head);
  return { head, fence: closable ? { prefix: head, run: first[0] } : "unclosable" };
}

function afterLine(fence: Fence, line: string): Fence | undefined {
  if (fence === "unclosable" || !line.includes(fence.run)) return fence;
  const [, prefix, run] = CLOSING_LINE.exec(line) ?? [];
  return prefix === fence.prefix && run?.startsWith(fence.run) === true ? undefined : "unclosable";
}

/**
 * Removes every fenced code block, from its opening run of backticks or tildes on. `open` is true
 * when a block is not closed at the end of the text. Kept lines are joined with `\n`.
 */
export function withoutFences(text: string): { readonly text: string; readonly open: boolean } {
  const kept: string[] = [];
  let fence: Fence | undefined;
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (fence === undefined) {
      const opened = openedBy(line);
      kept.push(opened.head);
      fence = opened.fence;
    } else {
      fence = afterLine(fence, line);
    }
  }
  return { text: kept.join("\n"), open: fence !== undefined };
}
