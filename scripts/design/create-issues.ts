// Creates module parent issues, change sub-issues, sub-issue links and blocked-by
// dependencies on a GitHub repo. Idempotent: issues are matched by title.
// Usage: bun create-issues.ts <owner/repo> <breakdown.json> <state.json>
import { $, file } from "bun";
import process from "node:process";
import * as v from "valibot";
import { readJson, rowsSchema, stateSchema } from "./schemas.ts";

const [repo, breakdownPath, statePath] = process.argv.slice(2);
if (repo === undefined || breakdownPath === undefined || statePath === undefined)
  throw new Error("usage: <owner/repo> <breakdown.json> <state.json>");

const rows = await readJson(breakdownPath, rowsSchema);
const depsOf = new Map(rows.map((r) => [r[1], r[3]]));
const wave = new Map<string, number>();
const waveOf = (id: string): number => {
  const known = wave.get(id);
  if (known !== undefined) return known;
  const value = Math.max(-1, ...(depsOf.get(id) ?? []).map(waveOf)) + 1;
  wave.set(id, value);
  return value;
};
for (const r of rows) waveOf(r[1]);

const DESIGN = "https://github.com/ttdua/livespec/tree/main/docs/design/workbench";
const MODULE_TEXT: Record<string, string> = {
  foundation: "Repository scaffold and the shared domain contracts every module builds on.",
  "app-shell":
    "The single Bun binary: forked adapter-bun, daemon, localhost security, SQLite store.",
  "workflow-core":
    "The livespec domain: projects, Shapings, changes, requests, units, evidence, findings, Inputs, durable docs, references.",
  "repo-git": "Clones, change and unit worktrees, Verify runner, specs export, guarded push.",
  forge: "GitHub and Gitea through gh / tea accounts.",
  decider: "Model pools and the decider list (Jev and compatible deciders, rules fallback).",
  agents: "pi-acp, the livespec MCP server and tools, role prompts.",
  platform: "Workflow packs, skill library and MCP server library.",
  "session-pool": "ACP sessions, Input delivery, fix loop, prompt cache.",
  orchestrator: "The per-project orchestrator on pi-durable.",
  usage: "Usage records, prices and workflow metrics.",
  flows: "End-to-end flows: ship and merge, fix without spec change, spec init.",
  "web-ui": "The SvelteKit UI: board, dialogs, chat, review dialogs, timelines, settings, usage.",
  "remote-functions":
    "Follow-up changes that bring merged or in-progress work in line with the remote functions rules (`30-platform.md` §1b): batch reads, live events, field issues, safe settings reads, live stream transport and tracing. Each issue names the change it revisits and the gaps on `main`.",
};

const state = (await file(statePath).exists())
  ? await readJson(statePath, stateSchema)
  : v.parse(stateSchema, { issues: {} });
const save = () => Bun.write(statePath, JSON.stringify(state, null, 2));

async function ensureLabel(name: string, color: string) {
  if (state.labels.includes(name)) return;
  await $`gh label create ${name} --repo ${repo} --color ${color} --force`.quiet();
  state.labels.push(name);
  await save();
}

const existing = v.parse(
  v.array(v.object({ number: v.number(), title: v.string() })),
  JSON.parse(
    await $`gh issue list --repo ${repo} --state all --limit 500 --json number,title`.text(),
  ),
);
async function ensureIssue(
  key: string,
  title: string,
  body: string,
  labels: string[],
): Promise<number> {
  const known = state.issues[key];
  if (known !== undefined) return known;
  let number: number;
  const found = existing.find((i) => i.title === title);
  if (found) {
    number = found.number;
  } else {
    const url = (
      await $`gh issue create --repo ${repo} --title ${title} --body ${body} --label ${labels.join(",")}`.text()
    ).trim();
    number = Number(url.split("/").pop());
  }
  state.issues[key] = number;
  await save();
  return number;
}

/** The issue number recorded for `key`; every key is created before it is read. */
function issueNumber(key: string): number {
  const number = state.issues[key];
  if (number === undefined) throw new Error(`no issue recorded for ${key}`);
  return number;
}
const issueId = async (n: number) =>
  Number((await $`gh api repos/${repo}/issues/${n} --jq .id`.text()).trim());

// Labels
await ensureLabel("livespec:change", "0E8A16");
await ensureLabel("livespec:module", "5319E7");
const modules = [...new Set(rows.map((r) => r[0]))];
for (const m of modules) await ensureLabel(`module:${m}`, "C5DEF5");
for (const w of new Set(wave.values())) await ensureLabel(`wave:${w}`, "FBCA04");

// Module parent issues
for (const m of modules) {
  const children = rows
    .filter((r) => r[0] === m)
    .map((r) => `- \`${r[1]}\` (wave ${waveOf(r[1])})`)
    .join("\n");
  const body = `${MODULE_TEXT[m] ?? ""}\n\nChanges (sub-issues):\n${children}\n\nDesign: ${DESIGN}`;
  await ensureIssue(`module:${m}`, `Module: ${m}`, body, ["livespec:module", `module:${m}`]);
}

// Change issues
for (const [m, id, scope, deps] of rows) {
  const depText = deps.length > 0 ? deps.map((d) => `- \`${d}\``).join("\n") : "- none";
  const body = [
    `**OpenSpec change:** \`${id}\` (create with \`/opsx-new ${id}\`)`,
    `**Module:** \`${m}\` · **Wave:** ${waveOf(id)}`,
    "",
    "## Scope",
    scope,
    "",
    "## Depends on",
    depText,
    "",
    "Start when every dependency is merged (see the blocked-by links).",
    "",
    "## Design reference",
    `- Workflow: ${DESIGN}/01-workflow.md`,
    `- Change breakdown: ${DESIGN}/03-change-breakdown.md`,
    `- Details: ${DESIGN}/10-user-and-web-ui.md, ${DESIGN}/20-agents.md, ${DESIGN}/30-platform.md`,
  ].join("\n");
  await ensureIssue(`change:${id}`, `${id}: ${(scope.split(/[,:;(]/)[0] ?? scope).trim()}`, body, [
    "livespec:change",
    `module:${m}`,
    `wave:${waveOf(id)}`,
  ]);
}

// Sub-issue links
for (const [m, id] of rows) {
  const key = `${m}>${id}`;
  if (state.subIssues.includes(key)) continue;
  const parent = issueNumber(`module:${m}`);
  const childId = await issueId(issueNumber(`change:${id}`));
  const res =
    await $`gh api --method POST repos/${repo}/issues/${parent}/sub_issues -F sub_issue_id=${childId}`
      .nothrow()
      .quiet();
  if (res.exitCode !== 0 && !res.stderr.toString().includes("already"))
    throw new Error(`sub-issue ${key}: ${res.stderr.toString()}`);
  state.subIssues.push(key);
  await save();
}

// Blocked-by dependencies
for (const [, id, , deps] of rows) {
  for (const d of deps) {
    const key = `${id}<${d}`;
    if (state.blocks.includes(key)) continue;
    const blocked = issueNumber(`change:${id}`);
    const blockerId = await issueId(issueNumber(`change:${d}`));
    const res =
      await $`gh api --method POST repos/${repo}/issues/${blocked}/dependencies/blocked_by -F issue_id=${blockerId}`
        .nothrow()
        .quiet();
    if (res.exitCode !== 0 && !res.stderr.toString().includes("already"))
      throw new Error(`blocked-by ${key}: ${res.stderr.toString()}`);
    state.blocks.push(key);
    await save();
  }
}

process.stdout.write(
  `issues: ${Object.keys(state.issues).length}, sub-issue links: ${state.subIssues.length}, blocked-by links: ${state.blocks.length}\n`,
);
