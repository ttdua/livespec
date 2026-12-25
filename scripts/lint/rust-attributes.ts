/**
 * An attribute that switches a lint off. `line` is 1-based; `text` has its whitespace collapsed; `item` is
 * the attribute with the item it marks, or the attribute alone when inner; `refusal` says why no entry can
 * approve it.
 */
export type LintAttribute = {
  readonly line: number;
  readonly text: string;
  readonly item: string;
  readonly refusal?: string;
};

/** Offsets of one attribute, from its `#` to just past its `]`. */
type Attribute = { readonly start: number; readonly end: number; readonly outer: boolean };

/** An item under `#[cfg(test)]`: its first attribute, what follows them, and its end. */
type TestItem = { readonly start: number; readonly body: number; readonly end: number };

/** A comment opener, raw string, string or char literal. A lifetime and `r#name` match none. */
const NON_CODE =
  /\/\/.*|\/\*|(?<!\w)[bc]?r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"|'(?:\\(?:u\{[^}\n]*\}|.)[^'\n]*|[^\\'\n])'/gu;

/** What makes a construct an item; `union` and `macro_rules` are keywords only in that position. */
const ITEM =
  /^(?:pub(?:\s*\([^)]*\))?\s*)?(?:(?:fn|mod|struct|enum|trait|impl|use|const|static|type|unsafe|async|extern)\b|union\s+(?!(?:if|as)\b)[\p{XID_Start}_]|macro_rules\s*!)/u;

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

/** Attributes that switch a lint off or skip formatting, also through `cfg_attr`. */
const LINT_ATTRIBUTE = /\b(?:allow|expect)\s*\(|\brustfmt\s*::\s*skip\b/;

/** The offset of the first attribute of the item that `attributes[index]` belongs to. */
function groupStart(code: string, attributes: readonly Attribute[], index: number): number {
  let first = index;
  while (adjacent(code, attributes[first - 1], attributes[first])) first--;
  return attributes[first]?.start ?? 0;
}

/** The offset where the item that `attributes[index]` belongs to ends. */
function groupEnd(code: string, attributes: readonly Attribute[], index: number): number {
  let last = index;
  while (adjacent(code, attributes[last], attributes[last + 1])) last++;
  const attributesEnd = attributes[last]?.end ?? 0;
  const body = attributesEnd + code.slice(attributesEnd).search(/\S|$/);
  const terminators = ITEM.test(code.slice(body)) ? ";" : ";,";
  return constructEnd(code, body, terminators);
}

/** The attributes of `source` outside test code that hold `allow`, `expect` or `rustfmt::skip`. */
export function lintAttributes(source: string): LintAttribute[] {
  const code = blankNonCode(source);
  const attributes = attributesOf(code);
  const tests = testItemsOf(code, attributes);
  return attributes.flatMap((attribute, index) => {
    const { start, end, outer } = attribute;
    const text = code.slice(start, end);
    if (!LINT_ATTRIBUTE.test(text) || tests.some((item) => start >= item.start && start < item.end))
      return [];
    const itemStart = outer ? groupStart(code, attributes, index) : start;
    const itemEnd = outer ? groupEnd(code, attributes, index) : end;
    const refusal = /\ballow\s*\(/.test(text)
      ? "use `#[expect]`"
      : outer
        ? undefined
        : "it covers a whole module";
    return [
      {
        line: source.slice(0, start).split("\n").length,
        text: source.slice(start, end).replaceAll(/\s+/g, " "),
        item: source.slice(itemStart, itemEnd).replaceAll(/\s+/g, " ").trim(),
        ...(refusal === undefined ? {} : { refusal }),
      },
    ];
  });
}

const MODULE_DECLARATION = /\bmod\s+(?:r#)?(\w+)\s*;/g;

const PATH_VALUE = /\bpath\s*=\s*"((?:\\.|[^"\\])*)"/g;

/** The outer attributes of the item at `offset`, when only a visibility stands between them. */
function attributesBefore(
  code: string,
  attributes: readonly Attribute[],
  offset: number,
): Attribute[] {
  let last = -1;
  attributes.forEach((attribute, index) => {
    if (attribute.end <= offset) last = index;
  });
  const attribute = attributes[last];
  if (
    attribute === undefined ||
    !/^\s*(?:pub(?:\s*\([^)]*\))?\s*)?$/.test(code.slice(attribute.end, offset))
  )
    return [];
  let first = last;
  while (adjacent(code, attributes[first - 1], attributes[first])) first--;
  return attributes.slice(first, last + 1);
}

/**
 * The module declarations of `source` outside test code: `names` of the out-of-line `mod x;` at the top
 * level that have no plain `path` attribute, and the `path` values of all of them; `nested` is true inside a block.
 */
export function productionModules(source: string): {
  names: readonly string[];
  paths: readonly { value: string; nested: boolean }[];
} {
  const code = blankNonCode(source);
  const attributes = attributesOf(code);
  const tests = testItemsOf(code, attributes);
  const names: string[] = [];
  const paths: { value: string; nested: boolean }[] = [];
  for (const match of code.matchAll(MODULE_DECLARATION)) {
    const offset = match.index;
    if (tests.some((item) => offset >= item.start && offset < item.end)) continue;
    const group = attributesBefore(code, attributes, offset);
    const nested = !atTopLevel(code, offset);
    const relocated = group.some((attribute) =>
      /^#\[\s*path\b/.test(code.slice(attribute.start, attribute.end)),
    );
    if (!relocated) names.push(match[1] ?? "");
    for (const attribute of group) {
      for (const value of source.slice(attribute.start, attribute.end).matchAll(PATH_VALUE))
        paths.push({ value: value[1] ?? "", nested });
    }
  }
  return { names, paths };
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
