import { plainText, textLines, type TextDiff } from "#lib/features/references/domain.ts";

type Line = Readonly<{ stored: string; reading: string }>;

/** A removed line: `used` once it has a partner, `claimed` when a line elsewhere is stored alike. */
type Removed = Line & { used: boolean; claimed: boolean };

type Added = Line & Readonly<{ part: TextDiff[number] }>;

/** A removed part with the added lines that replace it; either side may be empty. */
type Hunk = Readonly<{ removed: readonly Removed[]; added: Added[] }>;

type Pairing = Readonly<{ paired: readonly Added[]; left: readonly Added[] }>;

/** The first line under `key` that is still wanted; a line once unwanted stays so. */
type Find = (key: string) => Removed | undefined;

const lineOf = (text: string): Line => {
  const stored = text.replace(/\n$/, "");
  return { stored, reading: plainText(stored) };
};

const unused = (line: Removed): boolean => !line.used;
const spare = (line: Removed): boolean => !line.used && !line.claimed;

function finderOf(lines: readonly Removed[], by: keyof Line, wanted = unused): Find {
  const queues = new Map<string, { alike: Removed[]; next: number }>();
  for (const line of lines) {
    const queue = queues.get(line[by]);
    if (queue === undefined) queues.set(line[by], { alike: [line], next: 0 });
    else queue.alike.push(line);
  }
  return (key) => {
    const queue = queues.get(key);
    if (queue === undefined) return undefined;
    let line = queue.alike[queue.next];
    while (line !== undefined && !wanted(line)) line = queue.alike[++queue.next];
    return line;
  };
}

/** Gives each added line in turn the removed line `find` has for its `by`, and uses it up. */
function pair(added: readonly Added[], by: keyof Line, find: Find): Pairing {
  const paired: Added[] = [];
  const left: Added[] = [];
  for (const line of added) {
    const partner = find(line[by]);
    if (partner === undefined) {
      left.push(line);
      continue;
    }
    partner.used = true;
    paired.push(line);
  }
  return { paired, left };
}

function hunksOf(diff: TextDiff): readonly Hunk[] {
  const hunks: Hunk[] = [];
  let open: Hunk | undefined;
  for (const part of diff) {
    if (part.kind === "same") {
      open = undefined;
    } else if (part.kind === "removed") {
      const removed = textLines(part.text).map((text) => ({
        ...lineOf(text),
        used: false,
        claimed: false,
      }));
      open = { removed, added: [] };
      hunks.push(open);
    } else {
      if (open === undefined) {
        open = { removed: [], added: [] };
        hunks.push(open);
      }
      open.added.push({ ...lineOf(part.text), part });
    }
  }
  return hunks;
}

/** Claims, for each of `added`, one removed line stored as it is. */
function claim(added: readonly Added[], removed: readonly Removed[]): void {
  const find = finderOf(removed, "stored", spare);
  for (const { stored } of added) {
    const line = find(stored);
    if (line !== undefined) line.claimed = true;
  }
}

/**
 * Pairs each hunk within itself: lines stored alike, then lines that read alike, sparing at first
 * the removed lines that only moved elsewhere. Returns the latter pairs as `paired`.
 */
function pairHunks(hunks: readonly Hunk[], removed: readonly Removed[]): Pairing {
  const unmoved = hunks.map((hunk) => ({
    removed: hunk.removed,
    added: pair(hunk.added, "stored", finderOf(hunk.removed, "stored")).left,
  }));
  claim(
    unmoved.flatMap((hunk) => hunk.added),
    removed,
  );
  const paired: Added[] = [];
  const left: Added[] = [];
  for (const hunk of unmoved) {
    const first = pair(hunk.added, "reading", finderOf(hunk.removed, "reading", spare));
    const then = pair(first.left, "reading", finderOf(hunk.removed, "reading"));
    paired.push(...first.paired, ...then.paired);
    left.push(...then.left);
  }
  return { paired, left };
}

/**
 * The added parts, each one stored line, that read as a removed line of the diffs but are stored
 * otherwise, so with other references. Each removed line pairs with one added line, the closest
 * first: in the same hunk, stored alike anywhere, then reading alike in the same diff, then in
 * another.
 */
export function changedReferences(diffs: readonly TextDiff[]): ReadonlySet<TextDiff[number]> {
  const files = diffs.map((diff) => {
    const hunks = hunksOf(diff);
    return { hunks, removed: hunks.flatMap((hunk) => hunk.removed) };
  });
  const removed = files.flatMap((file) => file.removed);
  const inHunks = files.map((file) => ({ file, ...pairHunks(file.hunks, removed) }));

  const findStored = finderOf(removed, "stored");
  const moved = inHunks.map(({ file, left }) => ({
    file,
    left: pair(left, "stored", findStored).left,
  }));
  const inFiles = moved.map(({ file, left }) =>
    pair(left, "reading", finderOf(file.removed, "reading")),
  );
  const across = pair(
    inFiles.flatMap((pairing) => pairing.left),
    "reading",
    finderOf(removed, "reading"),
  );

  const changed = [...inHunks, ...inFiles, across].flatMap((pairing) => pairing.paired);
  return new Set(changed.map((line) => line.part));
}
