import { pathOf } from "./paths.ts";
import type { DocItem, RequirementContent } from "./records.ts";
import { compareCodePoints, normaliseText } from "./text.ts";

export type RenderedFile = { readonly path: string; readonly content: string };

type Of<K extends DocItem["kind"]> = Extract<DocItem, { kind: K }>;

/** Renders docs to `specs/` files: sorted by path, LF only, one trailing newline. */
export function render(docs: readonly DocItem[]): readonly RenderedFile[] {
  const files = [
    ...docs.filter(isKind("capability")).map((c) => capabilityFile(c, docs)),
    ...textFile("product", docs),
    ...textFile("constraints", docs),
    ...glossaryFile(docs),
    ...docs.filter(isKind("decision")).map((d) => decisionFile(d, docs)),
  ];
  return files.toSorted((a, b) => compareCodePoints(a.path, b.path));
}

function isKind<K extends DocItem["kind"]>(kind: K): (d: DocItem) => d is Of<K> {
  return (d): d is Of<K> => d.kind === kind;
}

/** Blocks joined by one blank line; empty blocks are dropped; one trailing newline. */
function join(blocks: readonly string[]): string {
  return `${blocks.filter((b) => b !== "").join("\n\n")}\n`;
}

function capabilityFile(cap: Of<"capability">, docs: readonly DocItem[]): RenderedFile {
  const { name, purpose, paths } = cap.content;
  const requirements = docs
    .filter(isKind("requirement"))
    .filter((r) => r.content.capabilityId === cap.id)
    .toSorted((a, b) => a.content.position - b.content.position || compareCodePoints(a.id, b.id));
  const front = paths.length === 0 ? "" : `---\npaths: ${JSON.stringify(paths)}\n---`;
  const blocks = [
    front,
    `# ${name} Specification`,
    "## Purpose",
    normaliseText(purpose),
    "## Requirements",
    ...requirements.flatMap((r) => requirementBlocks(r.content)),
  ];
  return { path: pathOf(cap, docs), content: join(blocks) };
}

function requirementBlocks(req: RequirementContent): string[] {
  const head = [`### Requirement: ${req.name}`, normaliseText(req.text)].filter((l) => l !== "");
  return [
    head.join("\n"),
    ...req.scenarios.map((s) =>
      [
        `#### Scenario: ${s.name}`,
        ...s.when.map((w) => `- **WHEN** ${w}`),
        ...s.then.map((t) => `- **THEN** ${t}`),
      ].join("\n"),
    ),
  ];
}

function textFile(kind: "product" | "constraints", docs: readonly DocItem[]): RenderedFile[] {
  const item = docs.find(isKind(kind));
  return item === undefined
    ? []
    : [{ path: pathOf(item, docs), content: `${normaliseText(item.content.text)}\n` }];
}

function glossaryFile(docs: readonly DocItem[]): RenderedFile[] {
  const terms = docs
    .filter(isKind("glossary-term"))
    .toSorted((a, b) => compareCodePoints(a.content.term, b.content.term));
  const [first] = terms;
  if (first === undefined) return [];
  const lines = terms.map(
    (t) => `- **${t.content.term}**: ${normaliseText(t.content.definition)}\n`,
  );
  return [{ path: pathOf(first, docs), content: `# Glossary\n\n${lines.join("")}` }];
}

function decisionFile(dec: Of<"decision">, docs: readonly DocItem[]): RenderedFile {
  const { status, supersededBy, title, body } = dec.content;
  const next = docs.filter(isKind("decision")).find((d) => d.id === supersededBy);
  const front = [
    "---",
    `status: ${status}`,
    ...(status === "superseded" && next !== undefined
      ? [`superseded_by: ${next.content.number}`]
      : []),
    "---",
  ].join("\n");
  return {
    path: pathOf(dec, docs),
    content: join([front, `# ${title}`, normaliseText(body)]),
  };
}
