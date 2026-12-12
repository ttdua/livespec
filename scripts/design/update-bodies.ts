// Renders every change issue body from the breakdown and the briefs, checks every
// design link against the real headings, writes docs/design/workbench/04-change-briefs.md
// and (with --apply) edits the GitHub issues.
// Usage: bun update-bodies.ts <repo-root> <owner/repo> <state.json> [--apply]
import { $ } from "bun";
import { briefs } from "./briefs.ts";

const [root, repo, statePath, flag] = process.argv.slice(2);
const DESIGN_DIR = `${root}/docs/design/workbench`;
const WEB = `https://github.com/${repo}/blob/main/docs/design/workbench`;
const FILES: Record<string, string> = {
  W: "01-workflow.md",
  U: "10-user-and-web-ui.md",
  A: "20-agents.md",
  P: "30-platform.md",
  O: "00-overview.md",
};

type Row = [string, string, string, string[]];
const rows: Row[] = await Bun.file(`${DESIGN_DIR}/03-change-breakdown.json`).json();
const state: { issues: Record<string, number> } = await Bun.file(statePath).json();

// GitHub heading anchors, with -1, -2 suffixes for duplicates.
const anchors: Record<string, Map<string, string>> = {};
for (const [key, file] of Object.entries(FILES)) {
  const map = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const line of (await Bun.file(`${DESIGN_DIR}/${file}`).text()).split("\n")) {
    const m = /^#{1,6}\s+(.*)$/.exec(line);
    if (!m) continue;
    const text = (m[1] ?? "").trim();
    let slug = text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s/g, "-");
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    if (n > 0) slug = `${slug}-${n}`;
    if (!map.has(text)) map.set(text, slug);
  }
  anchors[key] = map;
}
const link = ([key, heading]: [string, string]) => {
  const slug = anchors[key]?.get(heading);
  if (!slug) throw new Error(`missing heading ${key} "${heading}"`);
  return `[${FILES[key]} › ${heading}](${WEB}/${FILES[key]}#${slug})`;
};

const deps = new Map(rows.map((r) => [r[1], r[3]]));
const wave = new Map<string, number>();
const waveOf = (id: string): number => {
  const known = wave.get(id);
  if (known !== undefined) return known;
  const value = Math.max(-1, ...(deps.get(id) ?? []).map(waveOf)) + 1;
  wave.set(id, value);
  return value;
};
const dependents = (id: string) => rows.filter((r) => r[3].includes(id)).map((r) => r[1]);
const num = (id: string) => state.issues[`change:${id}`];

const missing = rows.filter((r) => !briefs[r[1]]).map((r) => r[1]);
if (missing.length) throw new Error(`no brief for: ${missing.join(", ")}`);

function followUpSection(f: NonNullable<(typeof briefs)[string]["followUpOf"]>): string[] {
  const ref = (c: { id: string; pr?: number }) =>
    `\`${c.id}\` #${num(c.id)}${c.pr ? ` (PR #${c.pr})` : ""}`;
  return [
    "## Follow-up of",
    "",
    `Revisits ${f.changes.map(ref).join(", ")}. ${f.why}`,
    "",
    "Gaps (evidence on `main`):",
    "",
    ...f.gaps.map((g) => `- ${g}`),
    "",
    `Impact: ${f.impact}`,
    "",
  ];
}

function body([module, id, , depIds]: Row): string {
  const b = briefs[id];
  const n = num(id);
  const list = (xs: string[]) => xs.map((x) => `- ${x}`).join("\n");
  const prompt = [
    `/opsx-ff ${id}`,
    "",
    `Context: change \`${id}\` of the livespec workbench, GitHub issue ${repo}#${n}.`,
    `Goal: ${b.goal}`,
    "Before brainstorming, read the issue and every design section it links. Scope, out of scope,",
    "approved decisions and acceptance criteria in the issue are settled: do not reopen them;",
    `brainstorm only the open questions listed there${b.open?.length ? "" : " (none listed: confirm the design and move on)"}.`,
    depIds.length
      ? `Merged dependencies to build on: ${depIds.map((d) => `${d} (#${num(d)})`).join(", ")}.`
      : "No dependencies.",
    b.modifies?.length
      ? `Capabilities (modified specs): ${b.modifies.join(", ")}; no new capability.`
      : `Capability (new spec): ${id}.`,
    "Use the ports and in-memory fakes from domain-contracts for anything owned by another change.",
  ].join("\n");
  return [
    `**Change name:** \`${id}\` · **Module:** \`${module}\` · **Wave:** ${waveOf(id)}`,
    "",
    ...(b.followUpOf ? followUpSection(b.followUpOf) : []),
    "## Start",
    "",
    "Open a worktree for the change (`wt switch -c change/" +
      id +
      " --no-cd`), start pi in it, then send:",
    "",
    "```text",
    prompt,
    "```",
    "",
    "## Goal",
    "",
    b.goal,
    "",
    "## In scope (approved)",
    "",
    list(b.scope),
    "",
    ...(b.out?.length ? ["## Out of scope", "", list(b.out), ""] : []),
    "## Acceptance criteria",
    "",
    list(b.accept),
    "",
    ...(b.provides ? ["## Provides to later changes", "", b.provides, ""] : []),
    "## Open questions for the brainstorm",
    "",
    b.open?.length ? list(b.open) : "- None. The design is settled; confirm it and move on.",
    "",
    "## Dependencies",
    "",
    depIds.length
      ? list(depIds.map((d) => `\`${d}\` #${num(d)} (must be merged first)`))
      : "- None: can start now.",
    "",
    `Unblocks: ${
      dependents(id).length
        ? dependents(id)
            .map((d) => `\`${d}\` #${num(d)}`)
            .join(", ")
        : "nothing"
    }.`,
    "",
    "## Design references",
    "",
    list(b.refs.map(link)),
    ...(b.external?.length ? ["", "Other references:", "", list(b.external)] : []),
    "",
    "## Conventions",
    "",
    list([
      "Skills: `coding-standards`, `ddd-standards`; `svelte-coding-standards` for UI; TDD.",
      `Runtime config comes from \`AppConfig\` only, adapters are registered in the composition root, logs and spans go through the \`Logger\`/\`Tracer\` ports (D29–D31, [30-platform.md › 6](${WEB}/30-platform.md#6-config-composition-and-observability)).`,
      "Bun only (`bun`, `bunx`); code, docs and commits in English.",
      `Design overview: [00-overview.md](${WEB}/00-overview.md) (decisions D1–D31); full breakdown: [03-change-breakdown.md](${WEB}/03-change-breakdown.md).`,
    ]),
  ].join("\n");
}

const doc: string[] = [
  "---",
  "title: livespec workbench — change briefs",
  "summary: The brief of every change, as published on its GitHub issue, ready for /opsx-ff.",
  "---",
  "",
  "Generated from `03-change-breakdown.json` and the briefs; the GitHub issue of each change carries the same text.",
  "",
];
for (const r of rows)
  doc.push(`## \`${r[1]}\` (#${num(r[1])})`, "", body(r).replace(/^## /gm, "### "), "");
await Bun.write(`${DESIGN_DIR}/04-change-briefs.md`, doc.join("\n"));
console.log(`rendered ${rows.length} briefs; all design links resolved`);

if (flag === "--apply") {
  for (const r of rows) {
    await $`gh issue edit ${num(r[1])} --repo ${repo} --body ${body(r)}`.quiet();
    process.stdout.write(".");
  }
  console.log(`\nupdated ${rows.length} issues`);
}
