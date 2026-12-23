/** An attribute that switches a lint off; `line` is 1-based, `text` has its whitespace collapsed. */
export type LintAttribute = { readonly line: number; readonly text: string };

/** Offsets of one attribute, from its `#` to just past its `]`. */
type Attribute = { readonly start: number; readonly end: number; readonly outer: boolean };

/** An item under `#[cfg(test)]`: its first attribute, what follows them, and its end. */
type TestItem = { readonly start: number; readonly body: number; readonly end: number };

/** A comment opener, raw string, string or char literal. A lifetime and `r#name` match none. */
const NON_CODE =
  /\/\/.*|\/\*|(?<!\w)[bc]?r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"|'(?:\\(?:u\{[^}\n]*\}|.)[^'\n]*|[^\\'\n])'/gu;

/** What makes a construct an item; `union` and `macro_rules` are keywords only in that position. */
const ITEM =
  /^(?:pub(?:\s*\([^)]*\))?\s*)?(?:(?:fn|mod|struct|enum|trait|impl|use|const|static|type|unsafe|async|extern)\b|union\s+(?!if\b)[\p{XID_Start}_]|macro_rules\s*!)/u;

/** The offset past the block comment opened at `start`; Rust block comments nest. */
function blockCommentEnd(source: string, start: number): number {
  const delimiter = /\/\*|\*\//g;
  delimiter.lastIndex = start;
  let depth = 0;
  for (let match = delimiter.exec(source); match !== null; match = delimiter.exec(source)) {
    depth += match[0] === "/*" ? 1 : -1;
    if (depth === 0) return delimiter.lastIndex;
  }
  return source.length;
}

/** `source` with comments and literals turned into spaces; newlines and offsets stay. */
function blankNonCode(source: string): string {
  const token = new RegExp(NON_CODE);
  let code = "";
  let copied = 0;
  for (let match = token.exec(source); match !== null; match = token.exec(source)) {
    const end = match[0] === "/*" ? blockCommentEnd(source, match.index) : token.lastIndex;
    code += source.slice(copied, match.index);
    code += source.slice(match.index, end).replaceAll(/[^\n]/g, " ");
    copied = end;
    token.lastIndex = end;
  }
  return code + source.slice(copied);
}

/**
 * The offset where the construct starting at `start` ends: past the first of `terminators` at
 * depth 0 or the bracket closing a block opened there, else at the enclosing block's bracket.
 */
function constructEnd(code: string, start: number, terminators: string): number {
  let depth = 0;
  for (let index = start; index < code.length; index++) {
    const char = code.charAt(index);
    if ("([{".includes(char)) depth++;
    else if (")]}".includes(char)) {
      if (depth === 0) return index;
      depth--;
      if (depth === 0 && char === "}") return index + 1;
    } else if (depth === 0 && terminators.includes(char)) return index + 1;
  }
  return code.length;
}

function attributesOf(code: string): Attribute[] {
  return Array.from(code.matchAll(/#\s*(!?)\s*\[/g), (match) => {
    const open = match.index + match[0].length - 1;
    const close = constructEnd(code, open + 1, "");
    return { start: match.index, end: close + 1, outer: match[1] === "" };
  });
}

/** Whether only whitespace separates two outer attributes, so both belong to one item. */
function adjacent(code: string, first?: Attribute, second?: Attribute): boolean {
  if (first === undefined || second === undefined) return false;
  return first.outer && second.outer && code.slice(first.end, second.start).trim() === "";
}

/** The item that the `#[cfg(test)]` at `attributes[index]` marks, with all its outer attributes. */
function testItem(code: string, attributes: readonly Attribute[], index: number): TestItem {
  let first = index;
  let last = index;
  while (adjacent(code, attributes[first - 1], attributes[first])) first--;
  while (adjacent(code, attributes[last], attributes[last + 1])) last++;
  const start = attributes[first]?.start ?? 0;
  const attributesEnd = attributes[last]?.end ?? 0;
  const body = attributesEnd + code.slice(attributesEnd).search(/\S|$/);
  const terminators = ITEM.test(code.slice(body)) ? ";" : ";,";
  return { start, body, end: constructEnd(code, body, terminators) };
}

function testItemsOf(code: string, attributes: readonly Attribute[]): TestItem[] {
  return attributes.flatMap((attribute, index) => {
    const text = code.slice(attribute.start, attribute.end).replaceAll(/\s/g, "");
    return text === "#[cfg(test)]" ? [testItem(code, attributes, index)] : [];
  });
}

/** The attributes of `source` outside test code that hold `allow(...)` or `expect(...)`. */
export function lintAttributes(source: string): LintAttribute[] {
  const code = blankNonCode(source);
  const attributes = attributesOf(code);
  const tests = testItemsOf(code, attributes);
  return attributes
    .filter(
      ({ start, end }) =>
        /\b(?:allow|expect)\s*\(/.test(code.slice(start, end)) &&
        !tests.some((item) => start >= item.start && start < item.end),
    )
    .map(({ start, end }) => ({
      line: source.slice(0, start).split("\n").length,
      text: source.slice(start, end).replaceAll(/\s+/g, " "),
    }));
}

/** Whether `offset` of the blanked `code` lies outside every `{}` block. */
function atTopLevel(code: string, offset: number): boolean {
  const before = code.slice(0, offset);
  return before.split("{").length === before.split("}").length;
}

/**
 * The names `x` of every `#[cfg(test)] mod x;` in `source` whose file is `x.rs` or `x/` by
 * position: one with a `path` attribute or inside a block is left out, so its file stays checked.
 */
export function testModules(source: string): string[] {
  const code = blankNonCode(source);
  return testItemsOf(code, attributesOf(code)).flatMap((item) => {
    const declaration = /^(?:pub(?:\s*\([^)]*\))?\s*)?mod\s+(?:r#)?(\w+)\s*;/;
    const name = declaration.exec(code.slice(item.body))?.[1];
    const relocated = /\bpath\s*=/.test(code.slice(item.start, item.body));
    return name === undefined || relocated || !atTopLevel(code, item.start) ? [] : [name];
  });
}
