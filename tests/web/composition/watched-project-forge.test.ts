import { describe, expect, test } from "bun:test";
import { domainError, err, idOf, ok, type ForgePort } from "@livespec/contracts";
import { InMemoryForge, ManualClock } from "@livespec/contracts/fakes";
import { recordingLogger } from "@livespec/forge/testing";
import { fakeProjectForge } from "@livespec/mcp/testing";
import type { ForgeItemRef } from "@livespec/references";
import { watchedProjectForge } from "../../../apps/web/src/lib/server/composition/watched-project-forge.ts";

const REPO = { host: "github.com", owner: "acme", name: "api" };
const P1 = idOf("project", "p1");
const MERGE = { expectedHeadSha: "seed-sha-30", title: "t", message: "m" };

type Report = { projectId: string; item: ForgeItemRef };

async function setup(written?: () => void) {
  const { logger, records } = recordingLogger();
  const forge = new InMemoryForge({ marker: "<!-- m -->", clock: new ManualClock(new Date(0)) });
  forge.addRepository({ repo: REPO, defaultBranch: "main", private: false });
  forge.seedItem(REPO, { number: 12, kind: "issue", title: "Cap", state: "open" });
  forge.seedItem(REPO, { number: 30, kind: "pull-request", title: "Limit", state: "open" });
  forge.setBranchHead(REPO, "feature", "sha-1");
  const reports: Report[] = [];
  const watched = watchedProjectForge(
    fakeProjectForge({ p1: { forge, repo: REPO } }),
    (projectId, item) => {
      reports.push({ projectId, item });
      written?.();
    },
    logger,
  );
  const found = await watched.forProject(P1);
  if (!found.ok) throw new Error(found.error.code);
  return { watched, forge, port: found.value.forge, repo: found.value.repo, reports, records };
}

const issue = (number: number): Report => ({ projectId: P1, item: { kind: "issue", number } });
const pull = (number: number): Report => ({
  projectId: P1,
  item: { kind: "pull-request", number },
});

type Write = {
  readonly op: keyof ForgePort;
  readonly run: (port: ForgePort) => Promise<{ ok: boolean }>;
  readonly report: Report;
};

/** Writes on a number the caller already knows. */
const ON_KNOWN_NUMBER: readonly Write[] = [
  { op: "closeIssue", run: (p) => p.closeIssue(REPO, 12), report: issue(12) },
  {
    op: "updatePullRequest",
    run: (p) => p.updatePullRequest(REPO, 30, { title: "x" }),
    report: pull(30),
  },
  { op: "closePullRequest", run: (p) => p.closePullRequest(REPO, 30), report: pull(30) },
  { op: "squashMerge", run: (p) => p.squashMerge(REPO, 30, MERGE), report: pull(30) },
];

const createIssue = (p: ForgePort) => p.createIssue(REPO, { title: "n", body: "b" });
const createPull = (p: ForgePort) =>
  p.createPullRequest(REPO, { title: "n", body: "b", head: "feature", base: "main" });

describe("a successful write", () => {
  test.each(ON_KNOWN_NUMBER)("$op reports its item once", async ({ run, report }) => {
    const t = await setup();
    expect((await run(t.port)).ok).toBe(true);
    expect(t.reports).toEqual([report]);
  });

  test("createIssue reports the new issue once", async () => {
    const t = await setup();
    const created = await createIssue(t.port);
    if (!created.ok) throw new Error(created.error.code);
    expect(t.reports).toEqual([issue(created.value.number)]);
  });

  test("createPullRequest reports the new pull request once", async () => {
    const t = await setup();
    const created = await createPull(t.port);
    if (!created.ok) throw new Error(created.error.code);
    expect(t.reports).toEqual([pull(created.value.number)]);
  });
});

describe("a failed write", () => {
  test.each(ON_KNOWN_NUMBER)(
    "Unclear outcome is checked: $op that is unavailable reports its item",
    async ({ op, run, report }) => {
      const t = await setup();
      t.forge.failNext(op, "unavailable");
      expect(await run(t.port)).toMatchObject({ ok: false, error: { code: "unavailable" } });
      expect(t.reports).toEqual([report]);
    },
  );

  test.each(ON_KNOWN_NUMBER)("$op that conflicts reports nothing", async ({ op, run }) => {
    const t = await setup();
    t.forge.failNext(op, "conflict");
    expect(await run(t.port)).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(t.reports).toEqual([]);
  });

  test.each([
    { op: "createIssue", run: createIssue },
    { op: "createPullRequest", run: createPull },
  ] as const)("$op that is unavailable reports nothing", async ({ op, run }) => {
    const t = await setup();
    t.forge.failNext(op, "unavailable");
    expect((await run(t.port)).ok).toBe(false);
    expect(t.reports).toEqual([]);
  });
});

test("Label starts no read: labels, comments and reads report nothing", async () => {
  const t = await setup();
  const answers = [
    await t.port.ensureLabel(REPO, { name: "l", color: "fff" }),
    await t.port.addLabels(REPO, 12, ["l"]),
    await t.port.removeLabel(REPO, 12, "l"),
    await t.port.comment(REPO, 12, "c"),
    await t.port.listRepositories(),
    await t.port.listOpenIssues(REPO),
    await t.port.searchIssues(REPO, "Cap"),
    await t.port.listOpenItems(REPO),
    await t.port.searchItems(REPO, "Cap"),
    await t.port.getItems(REPO, [12, 30]),
    await t.port.getIssue(REPO, 12),
    await t.port.getPullRequest(REPO, 30),
    await t.port.getChecks(REPO, 30),
    await t.port.deleteBranch(REPO, "feature"),
  ];
  expect(answers.map((a) => a.ok)).toEqual(answers.map(() => true));
  expect(t.reports).toEqual([]);
});

test("the answer is the inner one, also when the callback throws", async () => {
  const t = await setup(() => {
    throw new Error("boom");
  });
  const inner = ok({ sha: "squash-30" });
  t.forge.squashMerge = async () => inner;
  expect(await t.port.squashMerge(REPO, 30, MERGE)).toBe(inner);
  const failure = err(domainError("unavailable", "gone"));
  t.forge.closeIssue = async () => failure;
  expect(await t.port.closeIssue(REPO, 12)).toBe(failure);
  expect(t.reports).toEqual([pull(30), issue(12)]);
});

test("a throwing callback is logged with the project and the error name only", async () => {
  const t = await setup(() => {
    throw new TypeError("secret title");
  });
  expect((await t.port.closeIssue(REPO, 12)).ok).toBe(true);
  await new Promise((done) => setImmediate(done));
  expect(t.records).toEqual([
    expect.objectContaining({
      level: "warn",
      msg: "forge item write report failed",
      fields: { projectId: P1, errorName: "TypeError" },
    }),
  ]);
  expect(JSON.stringify(t.records)).not.toContain("secret title");
});

test("a project without a forge is answered as the inner forge answers it", async () => {
  const t = await setup();
  const found = await t.watched.forProject(idOf("project", "other"));
  expect(found).toMatchObject({ ok: false, error: { code: "not-found" } });
});
