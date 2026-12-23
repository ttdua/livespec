type Translated = Readonly<{ source: string; end: number }>;

/** A `RegExp` escape that stands for exactly this character, inside and outside a class. */
const literal = (char: string): string => `\\u{${(char.codePointAt(0) ?? 0).toString(16)}}`;

/** The class that starts after the `[` before `start`; `undefined` when it is empty or open. */
function translateClass(chars: readonly string[], start: number): Translated | undefined {
  const negated = chars[start] === "!";
  let members = "";
  for (let i = negated ? start + 1 : start; i < chars.length; i++) {
    const char = chars[i] ?? "";
    if (char === "]") {
      if (members === "") return undefined;
      return { source: `[${negated ? "^" : ""}${members}]`, end: i };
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

/** The `RegExp` source of a glob; `undefined` when a class, a brace or an escape is left open. */
function translateGlob(pattern: string): string | undefined {
  const chars = Array.from(pattern);
  let source = "";
  let depth = 0;
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i] ?? "";
    if (char === "*") source += ".*";
    else if (char === "?") source += ".";
    else if (char === "{") {
      depth++;
      source += "(?:";
    } else if (char === "}" && depth > 0) {
      depth--;
      source += ")";
    } else if (char === "," && depth > 0) source += "|";
    else if (char === "[") {
      const translated = translateClass(chars, i + 1);
      if (translated === undefined) return undefined;
      source += translated.source;
      i = translated.end;
    } else if (char === "\\") {
      const next = chars[++i];
      if (next === undefined) return undefined;
      source += literal(next);
    } else source += literal(char);
  }
  return depth === 0 ? source : undefined;
}

function compile(pattern: string): RegExp | undefined {
  const source = translateGlob(pattern);
  if (source === undefined) return undefined;
  try {
    return new RegExp(`^${source}$`, "su");
  } catch {
    return undefined;
  }
}

/**
 * Matcher of one Gitea status check pattern, a glob over the whole name: `*` also crosses `/`,
 * `?` is one character, `[a-c]` and `[!a]` are classes, `{a,b}` are alternatives and `\` escapes.
 * A pattern that cannot be read as a glob matches only the name equal to it.
 */
export function contextMatcher(pattern: string): (name: string) => boolean {
  const expression = compile(pattern);
  if (expression === undefined) return (name) => name === pattern;
  return (name) => expression.test(name);
}
