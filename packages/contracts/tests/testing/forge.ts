import { describe, expect, test } from "bun:test";
import type { DomainError } from "../../src/kernel/errors.ts";
import type { Result } from "../../src/kernel/result.ts";
import type { RepoRef } from "../../src/kernel/records.ts";
import {
  type ForgeErrorCode,
  type ForgeItemSummary,
  type ForgePort,
  withMarker,
} from "../../src/ports/forge/port.ts";

export type ForgeSubject = {
  forge: ForgePort;
  repo: RepoRef;
  marker: string;
  /** Differs from `baseBranch` and has no pull request yet. */
  headBranch: string;
  baseBranch: string;
  /** Longest wait for search to see a new issue; must be below the search test timeout. */
  settleMs: number;
};

function must<T>(result: Result<T, DomainError<ForgeErrorCode>>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

function codeOf<T>(result: Result<T, DomainError<ForgeErrorCode>>): ForgeErrorCode | "ok" {
  return result.ok ? "ok" : result.error.code;
}

const POLL_MS = 100;
const DEFAULT_SEARCH_TIMEOUT_MS = 5000;
const UNKNOWN_NUMBER = 999_999_999;

/** Behaviour every `ForgePort` must satisfy; run against each adapter and fake. */
export function describeForgeContract(
  label: string,
  setup: () => ForgeSubject | Promise<ForgeSubject>,
  options: {
    readonly searchTimeoutMs?: number;
    /** Puts a new commit on `headBranch`; returns its sha. Without it the test that needs it is skipped. */
    readonly pushToHeadBranch?: (s: ForgeSubject) => string | Promise<string>;
  } = {},
) {
  const { pushToHeadBranch } = options;
  const searchTimeoutMs = options.searchTimeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS;
  describe(`ForgePort contract: ${label}`, () => {
    async function openPull(s: ForgeSubject, body = "P") {
      return must(
        await s.forge.createPullRequest(s.repo, {
          title: "Pull",
          body,
          head: s.headBranch,
          base: s.baseBranch,
        }),
      );
    }

    test("created issue reads back", async () => {
      const s = await setup();
      const created = must(await s.forge.createIssue(s.repo, { title: "T", body: "B" }));
      const issue = must(await s.forge.getIssue(s.repo, created.number));
      expect(issue.state).toBe("open");
      expect(issue.title).toBe("T");
      expect(issue.body.endsWith("B")).toBe(true);
    });

    test("labels are added and removed", async () => {
      const s = await setup();
      const { number } = must(await s.forge.createIssue(s.repo, { title: "T", body: "B" }));
      const labelSpec = { name: "livespec:x", color: "ededed" };
      must(await s.forge.ensureLabel(s.repo, labelSpec));
      must(await s.forge.addLabels(s.repo, number, [labelSpec.name]));
      expect(must(await s.forge.getIssue(s.repo, number)).labels).toContain(labelSpec.name);
      must(await s.forge.removeLabel(s.repo, number, labelSpec.name));
      expect(must(await s.forge.getIssue(s.repo, number)).labels).not.toContain(labelSpec.name);
      expect(codeOf(await s.forge.ensureLabel(s.repo, labelSpec))).toBe("ok");
    });

    test(
      "search finds an issue by its title",
      async () => {
        const s = await setup();
        const word = `zq${label.replace(/[^a-zA-Z]/g, "").toLowerCase()}search`;
        const { number } = must(await s.forge.createIssue(s.repo, { title: word, body: "B" }));
        const polls = Math.floor(s.settleMs / POLL_MS);
        let found = false;
        for (let i = 0; i <= polls && !found; i++) {
          if (i > 0) await new Promise((resolve) => setTimeout(resolve, POLL_MS));
          const hits = must(await s.forge.searchIssues(s.repo, word));
          found = hits.some((h) => h.number === number);
        }
        expect(found).toBe(true);
      },
      { timeout: searchTimeoutMs },
    );

    test("open issues are listed and pull requests are not", async () => {
      const s = await setup();
      const a = must(await s.forge.createIssue(s.repo, { title: "A", body: "B" }));
      const b = must(await s.forge.createIssue(s.repo, { title: "B", body: "B" }));
      const pr = await openPull(s);
      const numbers = must(await s.forge.listOpenIssues(s.repo)).map((i) => i.number);
      expect(numbers).toContain(a.number);
      expect(numbers).toContain(b.number);
      expect(numbers).not.toContain(pr.number);
    });

    test("open issues and pull requests are listed together", async () => {
      const s = await setup();
      const open = must(await s.forge.createIssue(s.repo, { title: "A", body: "B" }));
      const closed = must(await s.forge.createIssue(s.repo, { title: "C", body: "B" }));
      must(await s.forge.closeIssue(s.repo, closed.number));
      const pr = await openPull(s);
      const items = must(await s.forge.listOpenItems(s.repo));
      const kindOf = (n: number) => items.find((i) => i.number === n)?.kind;
      expect(kindOf(open.number)).toBe("issue");
      expect(kindOf(pr.number)).toBe("pull-request");
      expect(items.some((i) => i.number === closed.number)).toBe(false);
    });

    test(
      "search finds a pull request by its title",
      async () => {
        const s = await setup();
        const word = `zqpr${label.replace(/[^a-zA-Z]/g, "").toLowerCase()}search`;
        const pr = must(
          await s.forge.createPullRequest(s.repo, {
            title: word,
            body: "P",
            head: s.headBranch,
            base: s.baseBranch,
          }),
        );
        const polls = Math.floor(s.settleMs / POLL_MS);
        let hit: ForgeItemSummary | undefined;
        for (let i = 0; i <= polls && hit === undefined; i++) {
          if (i > 0) await new Promise((resolve) => setTimeout(resolve, POLL_MS));
          hit = must(await s.forge.searchItems(s.repo, word)).find((h) => h.number === pr.number);
        }
        expect(hit?.kind).toBe("pull-request");
      },
      { timeout: searchTimeoutMs },
    );

    test("closed issue leaves the open list", async () => {
      const s = await setup();
      const { number } = must(await s.forge.createIssue(s.repo, { title: "T", body: "B" }));
      must(await s.forge.closeIssue(s.repo, number));
      expect(must(await s.forge.getIssue(s.repo, number)).state).toBe("closed");
      const open = must(await s.forge.listOpenIssues(s.repo)).map((i) => i.number);
      expect(open).not.toContain(number);
    });

    test("reachable repositories include the fixture", async () => {
      const s = await setup();
      const repos = must(await s.forge.listRepositories());
      const found = repos.find(
        (r) =>
          r.repo.host === s.repo.host &&
          r.repo.owner === s.repo.owner &&
          r.repo.name === s.repo.name,
      );
      expect(found?.permissions).toEqual({ push: true, issues: true });
      expect(
        repos.some(
          (r) =>
            r.repo.host === s.repo.host &&
            r.repo.owner === s.repo.owner &&
            r.repo.name === s.repo.name,
        ),
      ).toBe(true);
    });

    test("pull request lifecycle", async () => {
      const s = await setup();
      const { number } = await openPull(s);
      must(await s.forge.updatePullRequest(s.repo, number, { title: "New title" }));
      const pr = must(await s.forge.getPullRequest(s.repo, number));
      expect(pr.state).toBe("open");
      expect(pr.title).toBe("New title");
      expect(pr.head).toBe(s.headBranch);
      expect(pr.base).toBe(s.baseBranch);
      expect(pr.headSha.length).toBeGreaterThan(0);
      expect(pr.mergeSha).toBeUndefined();
    });

    test("pull request without checks", async () => {
      const s = await setup();
      const { number } = await openPull(s);
      const checks = must(await s.forge.getChecks(s.repo, number));
      expect(checks.state).toBe("none");
      expect(checks.checks).toEqual([]);
    });

    test("squash merge requires the expected head", async () => {
      const s = await setup();
      const { number } = await openPull(s);
      const result = await s.forge.squashMerge(s.repo, number, {
        expectedHeadSha: "not-the-head",
        title: "T",
        message: "M",
      });
      expect(codeOf(result)).toBe("conflict");
      expect(must(await s.forge.getPullRequest(s.repo, number)).state).toBe("open");
    });

    test("squash merge closes the pull request", async () => {
      const s = await setup();
      const { number, headSha } = await openPull(s);
      const merged = must(
        await s.forge.squashMerge(s.repo, number, {
          expectedHeadSha: headSha,
          title: "T",
          message: "M",
        }),
      );
      expect(merged.sha.length).toBeGreaterThan(0);
      const read = must(await s.forge.getPullRequest(s.repo, number));
      expect(read.state).toBe("merged");
      expect(read.mergeSha).toBe(merged.sha);
    });

    test.skipIf(pushToHeadBranch === undefined)("Branch moved after the merge", async () => {
      if (pushToHeadBranch === undefined) throw new Error("the test needs pushToHeadBranch");
      const s = await setup();
      const { number, headSha: c1 } = await openPull(s);
      const opts = { expectedHeadSha: c1, title: "T", message: "M" };
      must(await s.forge.squashMerge(s.repo, number, opts));
      const merged = { state: "merged", head: s.headBranch, headSha: c1 };

      expect(await pushToHeadBranch(s)).not.toBe(c1);
      expect(must(await s.forge.getPullRequest(s.repo, number))).toMatchObject(merged);
      const updated = await s.forge.updatePullRequest(s.repo, number, { title: "New title" });
      expect(must(updated)).toMatchObject(merged);

      must(await s.forge.deleteBranch(s.repo, s.headBranch));
      expect(must(await s.forge.getPullRequest(s.repo, number))).toMatchObject(merged);
    });

    test("merged pull request cannot merge again", async () => {
      const s = await setup();
      const { number, headSha } = await openPull(s);
      const opts = { expectedHeadSha: headSha, title: "T", message: "M" };
      must(await s.forge.squashMerge(s.repo, number, opts));
      expect(codeOf(await s.forge.squashMerge(s.repo, number, opts))).toBe("conflict");
    });

    test("closed pull request", async () => {
      const s = await setup();
      const { number } = await openPull(s);
      must(await s.forge.closePullRequest(s.repo, number));
      expect(must(await s.forge.getPullRequest(s.repo, number)).state).toBe("closed");
    });

    test("issue body carries the marker", async () => {
      const s = await setup();
      const { number } = must(await s.forge.createIssue(s.repo, { title: "T", body: "B" }));
      expect(must(await s.forge.getIssue(s.repo, number)).body).toBe(withMarker(s.marker, "B"));
    });

    test("issue comment carries the marker", async () => {
      const s = await setup();
      const { number } = must(await s.forge.createIssue(s.repo, { title: "T", body: "B" }));
      must(await s.forge.comment(s.repo, number, "C"));
      const comments = must(await s.forge.getIssue(s.repo, number)).comments;
      expect(comments.at(-1)?.body).toBe(withMarker(s.marker, "C"));
    });

    test("pull request body carries the marker on create and update", async () => {
      const s = await setup();
      const { number } = await openPull(s, "P");
      expect(must(await s.forge.getPullRequest(s.repo, number)).body).toBe(
        withMarker(s.marker, "P"),
      );
      must(await s.forge.updatePullRequest(s.repo, number, { body: "Q" }));
      expect(must(await s.forge.getPullRequest(s.repo, number)).body).toBe(
        withMarker(s.marker, "Q"),
      );
    });

    test("pull request comment carries the marker", async () => {
      const s = await setup();
      const { number } = await openPull(s);
      must(await s.forge.comment(s.repo, number, "C"));
      const comments = must(await s.forge.getPullRequest(s.repo, number)).comments;
      expect(comments.at(-1)?.body).toBe(withMarker(s.marker, "C"));
    });

    test("items are read by number", async () => {
      const s = await setup();
      const open = must(await s.forge.createIssue(s.repo, { title: "A", body: "Body A" }));
      const closed = must(await s.forge.createIssue(s.repo, { title: "C", body: "Body C" }));
      must(await s.forge.closeIssue(s.repo, closed.number));
      const pr = await openPull(s, "Body P");
      const numbers = [open.number, closed.number, pr.number, UNKNOWN_NUMBER, open.number];
      const items = must(await s.forge.getItems(s.repo, numbers)).toSorted(
        (a, b) => a.number - b.number,
      );
      expect(items.map(({ body: _body, url: _url, ...item }) => item)).toEqual([
        { number: open.number, kind: "issue", title: "A", state: "open" },
        { number: closed.number, kind: "issue", title: "C", state: "closed" },
        { number: pr.number, kind: "pull-request", title: "Pull", state: "open" },
      ]);
      expect(items.map((i) => i.url)).toEqual([open.url, closed.url, pr.url]);
      expect(items[0]?.body.endsWith("Body A")).toBe(true);
      expect(items[1]?.body.endsWith("Body C")).toBe(true);
      expect(items[2]?.body.endsWith("Body P")).toBe(true);
    });

    test("items of an unknown repository", async () => {
      const s = await setup();
      const missing = { ...s.repo, name: `${s.repo.name}-missing` };
      expect(codeOf(await s.forge.getItems(missing, [1]))).toBe("not-found");
      expect(must(await s.forge.getItems(missing, []))).toEqual([]);
    });

    test("unknown issue is not found", async () => {
      const s = await setup();
      expect(codeOf(await s.forge.getIssue(s.repo, 999999))).toBe("not-found");
    });

    test("deleted branch", async () => {
      const s = await setup();
      expect(codeOf(await s.forge.deleteBranch(s.repo, s.headBranch))).toBe("ok");
      expect(codeOf(await s.forge.deleteBranch(s.repo, s.headBranch))).toBe("ok");
      const created = await s.forge.createPullRequest(s.repo, {
        title: "Pull",
        body: "P",
        head: s.headBranch,
        base: s.baseBranch,
      });
      expect(created.ok).toBe(false);
    });
  });
}
