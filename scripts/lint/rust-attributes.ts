/**
 * An attribute that switches a lint off. `line` is 1-based; `text` has its whitespace collapsed; `item` is
 * the attribute with the item it marks, or the attribute alone when inner, as written with CRLF read as
 * LF and both ends trimmed; `refusal` says why no entry can approve it.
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

/** An item whose body is the block that closes it, or that ends at its own `;` when it has none. */
const BLOCK_ITEM =
  /^(?:pub(?:\s*\([^)]*\))?\s*)?(?:(?:fn|mod|struct|impl|trait|enum|extern|macro_rules)\b|union\s+(?!(?:if|as)\b)[\p{XID_Start}_]|unsafe\s+(?:fn|impl|trait|extern)\b|async\s+fn\b|const\s+fn\b)/u;

/** A `macro_rules` item up to the delimiter that opens its rules. */
const MACRO_RULES = /^macro_rules\s*!\s*(?:r#)?\p{XID_Continue}+\s*(?=[([{])/u;

/** An item whose expression may hold blocks, so only its `;` at depth 0 ends it. */
const SEMICOLON_ITEM = /^(?:pub(?:\s*\([^)]*\))?\s*)?(?:const|static|type|use)\b/u;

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
 * The offset where the construct starting at `start` ends: past the first of `terminators` at depth 0,
 * past the block closed at depth 0 when `stopAtBlock`, else at the bracket that closes the enclosing one.
 */
function constructEnd(
  code: string,
  start: number,
  terminators: string,
  stopAtBlock: boolean,
): number {
  let depth = 0;
  for (let index = start; index < code.length; index++) {
    const char = code.charAt(index);
    if ("([{".includes(char)) depth++;
    else if (")]}".includes(char)) {
      if (depth === 0) return index;
      depth--;
      if (depth === 0 && char === "}" && stopAtBlock) return index + 1;
    } else if (depth === 0 && terminators.includes(char)) return index + 1;
  }
  return code.length;
}

function attributesOf(code: string): Attribute[] {
  return Array.from(code.matchAll(/#\s*(!?)\s*\[/g), (match) => {
    const open = match.index + match[0].length - 1;
    const close = constructEnd(code, open + 1, "", true);
    return { start: match.index, end: close + 1, outer: match[1] === "" };
  });
}

/** Whether only whitespace separates two outer attributes, so both belong to one item. */
function adjacent(code: string, first?: Attribute, second?: Attribute): boolean {
  if (first === undefined || second === undefined) return false;
  return first.outer && second.outer && code.slice(first.end, second.start).trim() === "";
}

/** The offset of the first outer attribute of the item that `attributes[index]` belongs to. */
function groupStart(code: string, attributes: readonly Attribute[], index: number): number {
  let first = index;
  while (adjacent(code, attributes[first - 1], attributes[first])) first--;
  return attributes[first]?.start ?? 0;
}

/** The offset where the item that `attributes[index]` belongs to starts, after all its outer attributes. */
function bodyStart(code: string, attributes: readonly Attribute[], index: number): number {
  let last = index;
  while (adjacent(code, attributes[last], attributes[last + 1])) last++;
  const attributesEnd = attributes[last]?.end ?? 0;
  return attributesEnd + code.slice(attributesEnd).search(/\S|$/);
}

/** The offset of the bracket that closes the one at `open`, or the length of `code` when none does. */
function closerOf(code: string, open: number): number {
  return constructEnd(code, open + 1, "", false);
}

/** How the character at `index` changes the generic depth; the `>` of `->` and `=>` changes nothing. */
function angleStep(code: string, index: number): number {
  const char = code.charAt(index);
  if (char === "<") return 1;
  return char === ">" && !"-=".includes(code.charAt(index - 1)) ? -1 : 0;
}

/** The offset past the generic parameters that start at `index`, or `index` when there are none. */
function genericsEnd(code: string, index: number): number {
  if (code.charAt(index) !== "<") return index;
  let depth = 0;
  for (let at = index; at < code.length; at++) {
    if ("([{".includes(code.charAt(at))) {
      at = closerOf(code, at);
      continue;
    }
    depth += angleStep(code, at);
    if (depth === 0) return at + 1;
  }
  return code.length;
}

/** Whether `rest` starts a tuple struct, whose fields are in parentheses and hold no block of their own. */
function isTupleStruct(rest: string): boolean {
  const head = /^(?:pub(?:\s*\([^)]*\))?\s*)?struct\s+(?:r#)?\w+\s*/.exec(rest);
  if (head === null) return false;
  return /^\s*\(/.test(rest.slice(genericsEnd(rest, head[0].length)));
}

/**
 * The offset past the `}` closing the first `{` of the header at `body` that is outside brackets and
 * generics, or past its `;` there. A block inside them is part of the header.
 */
function bodyBlockEnd(code: string, body: number): number {
  let depth = 0;
  for (let index = body; index < code.length; index++) {
    const char = code.charAt(index);
    if ("([{".includes(char)) {
      const close = closerOf(code, index);
      if (char === "{" && depth === 0) return close + 1;
      index = close;
    } else if (char === ";" && depth === 0) return index + 1;
    else depth += angleStep(code, index);
  }
  return code.length;
}

/** The offset past the delimiter opened at `open` and the `;` after it, when there is one. */
function delimitedEnd(code: string, open: number): number {
  const end = closerOf(code, open) + 1;
  return end + (/^\s*;/.exec(code.slice(end))?.[0].length ?? 0);
}

/**
 * The offset where the item that starts at `body` ends. A `macro_rules` item ends with the delimiter of
 * its rules. A tuple struct, `const`, `static`, `type` or `use` ends at its `;`. Any other block item,
 * a braced struct included, ends with its body or its `;`. Everything else ends at its `;`, at the block
 * that closes it when it is an item, or before the enclosing bracket.
 */
function itemEnd(code: string, body: number): number {
  const rest = code.slice(body);
  const macro = MACRO_RULES.exec(rest);
  if (macro !== null) return delimitedEnd(code, body + macro[0].length);
  if (SEMICOLON_ITEM.test(rest) && !BLOCK_ITEM.test(rest))
    return constructEnd(code, body, ";", false);
  if (isTupleStruct(rest)) return constructEnd(code, body, ";", false);
  if (BLOCK_ITEM.test(rest)) return bodyBlockEnd(code, body);
  const block = ITEM.test(rest) && !/^(?:unsafe|async)\b/.test(rest);
  return constructEnd(code, body, ";", block);
}

/** A closure that starts with keywords which otherwise open an item. */
const CLOSURE = /^(?:(?:static|async|move)\b\s*)+\|/;

/**
 * The item that the `#[cfg(test)]` at `attributes[index]` marks. It ends at the first `;` at depth 0
 * (or `,` when it is not an item) or with the first block closed at depth 0.
 */
function testItem(code: string, attributes: readonly Attribute[], index: number): TestItem {
  const start = groupStart(code, attributes, index);
  const body = bodyStart(code, attributes, index);
  const rest = code.slice(body);
  const terminators = ITEM.test(rest) && !CLOSURE.test(rest) ? ";" : ";,";
  return { start, body, end: constructEnd(code, body, terminators, true) };
}

function testItemsOf(code: string, attributes: readonly Attribute[]): TestItem[] {
  return attributes.flatMap((attribute, index) => {
    const text = code.slice(attribute.start, attribute.end).replaceAll(/\s/g, "");
    return text === "#[cfg(test)]" ? [testItem(code, attributes, index)] : [];
  });
}

/** Attributes that switch a lint off or skip formatting, also through `cfg_attr`. */
const LINT_ATTRIBUTE =
  /\b(?:allow|expect)\s*\(|\brustfmt\s*::\s*(?:r#)?skip\b|\b(?:r#)?rustfmt_skip\b/;

/**
 * What brings another file under an attribute: `mod x;`, a macro's `$name` included, or
 * `include!`.
 */
const OTHER_FILE = /\bmod\s+(?:r#|\$)?\p{XID_Continue}+\s*;|\binclude\s*!/u;

/** Why no entry can approve the attribute `text` that covers `covered`, or `undefined`. */
function refusalOf(text: string, outer: boolean, covered: string): string | undefined {
  if (/\ballow\s*\(/.test(text)) return "use `#[expect]`";
  if (!outer) return "it covers a whole module";
  return OTHER_FILE.test(covered) ? "it covers a whole file" : undefined;
}

/**
 * The attributes of `source` outside test code that hold `allow`, `expect`, `rustfmt::skip` or
 * `rustfmt_skip`.
 */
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
    const coveredEnd = outer ? itemEnd(code, bodyStart(code, attributes, index)) : end;
    const refusal = refusalOf(text, outer, code.slice(itemStart, coveredEnd));
    return [
      {
        line: lineOf(source, start),
        text: source.slice(start, end).replaceAll(/\s+/g, " "),
        item: source.slice(itemStart, coveredEnd).replaceAll("\r\n", "\n").trim(),
        ...(refusal === undefined ? {} : { refusal }),
      },
    ];
  });
}

/** A use of `include!`, whatever path stands before it; the `!=` operator is none. */
const INCLUDE = /\binclude\s*!(?!=)/g;

/** An attribute that is, or may through `cfg_attr` become, a `path` attribute. */
const PATH_ATTRIBUTE = /^#\s*!?\s*\[\s*(?:r#)?(?:path|cfg_attr)\b/;

const PLAIN_STRING = /^\s*"([^"\\]*)"/;

/**
 * A `path` attribute. `values` has one element per `path =` in it, `undefined` for a value that is not
 * a string literal without escapes. `resolvable` is false inside a block and through `cfg_attr`,
 * where a value does not locate its file from the folder of the source file.
 */
type PathAttribute = {
  readonly line: number;
  readonly text: string;
  readonly values: readonly (string | undefined)[];
  readonly resolvable: boolean;
};

const lineOf = (source: string, offset: number): number =>
  source.slice(0, offset).split("\n").length;

/**
 * What brings other source into `source` outside test code: the trimmed line of each `include!`, and
 * each `path` attribute.
 */
export function sourceReferences(source: string): {
  includes: readonly { line: number; text: string }[];
  paths: readonly PathAttribute[];
} {
  const code = blankNonCode(source);
  const attributes = attributesOf(code);
  const tests = testItemsOf(code, attributes);
  const inTest = (offset: number) =>
    tests.some((item) => offset >= item.start && offset < item.end);
  const lines = source.split("\n");
  const includes = Array.from(code.matchAll(INCLUDE))
    .filter((match) => !inTest(match.index))
    .map((match) => {
      const line = lineOf(source, match.index);
      return { line, text: (lines[line - 1] ?? "").trim() };
    });
  const paths = attributes.flatMap(({ start, end }): readonly PathAttribute[] => {
    const attribute = code.slice(start, end);
    if (inTest(start) || !PATH_ATTRIBUTE.test(attribute)) return [];
    const values = Array.from(
      attribute.matchAll(/\bpath\s*=/g),
      (match) => PLAIN_STRING.exec(source.slice(start + match.index + match[0].length, end))?.[1],
    );
    if (values.length === 0) return [];
    const resolvable = atTopLevel(code, start) && !/\bcfg_attr\b/.test(attribute);
    const text = source.slice(start, end).replaceAll(/\s+/g, " ");
    return [{ line: lineOf(source, start), text, values, resolvable }];
  });
  return { includes, paths };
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

/** Whether `offset` of the blanked `code` lies outside every `{}` block. */
function atTopLevel(code: string, offset: number): boolean {
  const before = code.slice(0, offset);
  return before.split("{").length === before.split("}").length;
}

/**
 * The module declarations of `source` outside test code. `names` has every `mod x;` without a `path`
 * attribute, with its name; `paths` has the value of every `path` attribute on such a declaration. Both
 * carry `nested`, true inside a block, where the value does not locate the module's file: the caller
 * matches its base name against file names and folder names alike.
 */
export function productionModules(source: string): {
  names: readonly { value: string; nested: boolean }[];
  paths: readonly { value: string; nested: boolean }[];
} {
  const code = blankNonCode(source);
  const attributes = attributesOf(code);
  const tests = testItemsOf(code, attributes);
  const names: { value: string; nested: boolean }[] = [];
  const paths: { value: string; nested: boolean }[] = [];
  for (const match of code.matchAll(MODULE_DECLARATION)) {
    const offset = match.index;
    if (tests.some((item) => offset >= item.start && offset < item.end)) continue;
    const group = attributesBefore(code, attributes, offset);
    const nested = !atTopLevel(code, offset);
    const relocated = group.some((attribute) =>
      /^#\[\s*path\b/.test(code.slice(attribute.start, attribute.end)),
    );
    if (!relocated) names.push({ value: match[1] ?? "", nested });
    for (const attribute of group) {
      for (const value of source.slice(attribute.start, attribute.end).matchAll(PATH_VALUE))
        paths.push({ value: value[1] ?? "", nested });
    }
  }
  return { names, paths };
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
