/** A state consumes one character, or forks without consuming to every state in `to`. */
type State =
  | Readonly<{ accepts: (char: string) => boolean; next: number }>
  | Readonly<{ to: readonly number[] }>;

type Group = Readonly<{ starts: number[]; exits: number[][] }>;
type CharClass = Readonly<{ accepts: (char: string) => boolean; end: number }>;

const anyChar = (): boolean => true;

/** A `RegExp` escape that stands for exactly this character, inside a class. */
const literal = (char: string): string => `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`;

/** The test of one character against a class; `undefined` when a range is out of order. */
function classTest(source: string): ((char: string) => boolean) | undefined {
  try {
    const expression = new RegExp(`^${source}$`, "u");
    return (char) => expression.test(char);
  } catch {
    return undefined;
  }
}

/** The class that starts after the `[` before `start`; `undefined` when it cannot be read. */
function readClass(chars: readonly string[], start: number): CharClass | undefined {
  const negated = chars[start] === "!";
  let members = "";
  for (let i = negated ? start + 1 : start; i < chars.length; i++) {
    const char = chars[i] ?? "";
    if (char === "]") {
      if (members === "") return undefined;
      const accepts = classTest(`[${negated ? "^" : ""}${members}]`);
      return accepts === undefined ? undefined : { accepts, end: i };
    }
    const next = chars[i + 1];
    if (char === "\\") {
      if (next === undefined) return undefined;
      members += literal(next);
      i++;
    } else {
      const isRange = char === "-" && members !== "" && next !== undefined && next !== "]";
      members += isRange ? "-" : literal(char);
    }
  }
  return undefined;
}

/** The states of a glob; `undefined` when a class, a brace or an escape is left open. */
function compile(pattern: string): readonly State[] | undefined {
  const chars = Array.from(pattern);
  const states: State[] = [];
  const open: Group[] = [];
  const consume = (accepts: (char: string) => boolean): void => {
    states.push({ accepts, next: states.length + 1 });
  };
  const consumeExactly = (expected: string): void => consume((char) => char === expected);
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i] ?? "";
    const group = open.at(-1);
    if (char === "*") {
      const fork = states.length;
      states.push({ to: [fork + 1, fork + 2] }, { accepts: anyChar, next: fork });
    } else if (char === "?") consume(anyChar);
    else if (char === "{") {
      const starts = [states.length + 1];
      states.push({ to: starts });
      open.push({ starts, exits: [] });
    } else if (char === "," && group !== undefined) {
      const exit: number[] = [];
      states.push({ to: exit });
      group.exits.push(exit);
      group.starts.push(states.length);
    } else if (char === "}" && group !== undefined) {
      open.pop();
      for (const exit of group.exits) exit.push(states.length);
    } else if (char === "[") {
      const read = readClass(chars, i + 1);
      if (read === undefined) return undefined;
      consume(read.accepts);
      i = read.end;
    } else if (char === "\\") {
      const next = chars[++i];
      if (next === undefined) return undefined;
      consumeExactly(next);
    } else consumeExactly(char);
  }
  return open.length === 0 ? states : undefined;
}

/** `from` and every state reachable from them without consuming a character. */
function reach(states: readonly State[], from: readonly number[]): ReadonlySet<number> {
  const reached = new Set<number>();
  const pending = [...from];
  for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
    if (reached.has(at)) continue;
    reached.add(at);
    const state = states[at];
    if (state !== undefined && "to" in state) pending.push(...state.to);
  }
  return reached;
}

/** Whether the whole name leads to the end; the work is bounded by states times characters. */
function run(states: readonly State[], name: string): boolean {
  let current = reach(states, [0]);
  for (const char of name) {
    const next: number[] = [];
    for (const at of current) {
      const state = states[at];
      if (state !== undefined && "accepts" in state && state.accepts(char)) next.push(state.next);
    }
    if (next.length === 0) return false;
    current = reach(states, next);
  }
  return current.has(states.length);
}

/**
 * Matcher of one Gitea status check pattern, a glob over the whole name: `*` also crosses `/`,
 * `?` is one character, `[a-c]` and `[!a]` are classes, `{a,b}` are alternatives and `\` escapes.
 * A pattern that cannot be read as a glob matches only the name equal to it. Matching time grows
 * with the pattern length times the name length, whatever the pattern.
 */
export function contextMatcher(pattern: string): (name: string) => boolean {
  const states = compile(pattern);
  if (states === undefined) return (name) => name === pattern;
  return (name) => run(states, name);
}
