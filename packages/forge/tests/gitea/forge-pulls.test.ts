import { nth } from "../support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { withMarker } from "@livespec/contracts";
import { MARKER, pages, REPO, setup, urlOf } from "./forge-test-kit.ts";

const json = (body: string | undefined): unknown => JSON.parse(body ?? "null");
const pull = (extra: object = {}) => ({
  number: 9,
  title: "T",
  body: "b",
  state: "open",
  merged: false,
  head: { ref: "feat", sha: "abc", repo: { id: 1 } },
  base: { ref: "main", repo: { id: 1 } },
  html_url: "u",
  ...extra,
});
const status = (context: string, s: string) => ({ context, status: s, target_url: null });
const checks = (...s: ReturnType<typeof status>[]) => ({ state: "x", statuses: s });

const unprotected = { status: 200, body: { enable_status_check: false } };

describe("Gitea pull requests", () => {
  test("createPullRequest sends the marker body; 409 is conflict", async () => {
    const t = setup([{ status: 201, body: pull() }]);
    const r = await t.forge.createPullRequest(REPO, {
      title: "T",
      body: "P",
      head: "feat",
      base: "main",
    });
    expect(r.ok).toBe(true);
    expect(urlOf(nth(t.requests, 0).url).pathname).toBe("/api/v1/repos/acme/app/pulls");
    expect(json(nth(t.requests, 0).body)).toEqual({
      head: "feat",
      base: "main",
      title: "T",
      body: withMarker(MARKER, "P"),
    });
    const c = setup([{ status: 409, body: { message: "exists" } }]);
    const rc = await c.forge.createPullRequest(REPO, {
      title: "T",
      body: "P",
      head: "feat",
      base: "main",
    });
    expect(!rc.ok && rc.error.code).toBe("conflict");
  });

  test("updatePullRequest sends only the given fields", async () => {
    const t = setup([
      { status: 200, body: pull() },
      { status: 200, body: [] },
    ]);
    const r = await t.forge.updatePullRequest(REPO, 9, { title: "T" });
    expect(r.ok && r.value.comments).toEqual([]);
    expect(json(nth(t.requests, 0).body)).toEqual({ title: "T" });
    const b = setup([
      { status: 200, body: pull() },
      { status: 200, body: [] },
    ]);
    await b.forge.updatePullRequest(REPO, 9, { body: "Q" });
    expect(json(nth(b.requests, 0).body)).toEqual({ body: withMarker(MARKER, "Q") });
  });

  test("getPullRequest reads merged and closePullRequest patches", async () => {
    const t = setup([
      { status: 200, body: pull({ state: "closed", merged: true }) },
      { status: 200, body: [] },
    ]);
    const r = await t.forge.getPullRequest(REPO, 9);
    expect(r.ok && r.value.state).toBe("merged");
    const c = setup([{ status: 201, body: pull() }]);
    expect((await c.forge.closePullRequest(REPO, 9)).ok).toBe(true);
    expect(nth(c.requests, 0).method).toBe("PATCH");
    expect(urlOf(nth(c.requests, 0).url).pathname).toBe("/api/v1/repos/acme/app/pulls/9");
    expect(json(nth(c.requests, 0).body)).toEqual({ state: "closed" });
  });

  test("getChecks summarises statuses", async () => {
    const none = setup([
      { status: 200, body: pull() },
      { status: 200, body: { state: "pending", statuses: [] } },
      unprotected,
    ]);
    const r = await none.forge.getChecks(REPO, 9);
    expect(r.ok && r.value.state).toBe("none");
    const u = urlOf(nth(none.requests, 1).url);
    expect(u.pathname).toBe("/api/v1/repos/acme/app/commits/abc/status");
    expect(Object.fromEntries(u.searchParams)).toEqual({ limit: "50", page: "1" });

    const bad = setup([
      { status: 200, body: pull() },
      { status: 200, body: checks(status("a", "success"), status("b", "warning")) },
      unprotected,
    ]);
    const rb = await bad.forge.getChecks(REPO, 9);
    expect(rb.ok && [rb.value.state, rb.value.checks.length]).toEqual(["failure", 2]);

    const pend = setup([
      { status: 200, body: pull() },
      { status: 200, body: checks(status("a", "success"), status("b", "pending")) },
      unprotected,
    ]);
    const rp = await pend.forge.getChecks(REPO, 9);
    expect(rp.ok && rp.value.state).toBe("pending");
  });

  test("getChecks treats null statuses as none and a non-list as unavailable", async () => {
    const nul = setup([
      { status: 200, body: pull() },
      { status: 200, body: { state: "pending", statuses: null } },
      unprotected,
    ]);
    const r = await nul.forge.getChecks(REPO, 9);
    expect(r.ok && r.value).toEqual({ state: "none", checks: [] });
    const bad = setup([
      { status: 200, body: pull() },
      { status: 200, body: { state: "pending", statuses: "x" } },
    ]);
    const rb = await bad.forge.getChecks(REPO, 9);
    expect(!rb.ok && rb.error.code).toBe("unavailable");
  });

  test("getChecks with eleven status pages is unavailable", async () => {
    const t = setup([
      { status: 200, body: pull() },
      ...pages(11, () => checks(status("a", "success"))),
    ]);
    const r = await t.forge.getChecks(REPO, 9);
    expect(!r.ok && r.error.code).toBe("unavailable");
  });
});

describe("Gitea squashMerge", () => {
  const opts = { expectedHeadSha: "abc", title: "T", message: "M" };

  test("merges guarded and reads the commit back", async () => {
    const t = setup([
      { status: 200, body: pull() },
      { status: 200 },
      { status: 200, body: pull({ state: "closed", merged: true, merge_commit_sha: "def" }) },
    ]);
    const r = await t.forge.squashMerge(REPO, 9, opts);
    expect(r).toEqual({ ok: true, value: { sha: "def" } });
    expect(nth(t.requests, 1).method).toBe("POST");
    expect(urlOf(nth(t.requests, 1).url).pathname).toBe("/api/v1/repos/acme/app/pulls/9/merge");
    expect(json(nth(t.requests, 1).body)).toEqual({
      do: "squash",
      head_commit_id: "abc",
      merge_title_field: "T",
      merge_message_field: "M",
    });
  });

  test("a read without merge commit is unavailable", async () => {
    const t = setup([
      { status: 200, body: pull() },
      { status: 200 },
      { status: 200, body: pull({ merged: true }) },
    ]);
    const r = await t.forge.squashMerge(REPO, 9, opts);
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("another head or a merged pull is conflict without a merge request", async () => {
    const a = setup([{ status: 200, body: pull() }]);
    const ra = await a.forge.squashMerge(REPO, 9, { ...opts, expectedHeadSha: "not-the-head" });
    expect(!ra.ok && ra.error.code).toBe("conflict");
    expect(a.requests).toHaveLength(1);
    const b = setup([{ status: 200, body: pull({ state: "closed", merged: true }) }]);
    const rb = await b.forge.squashMerge(REPO, 9, opts);
    expect(!rb.ok && rb.error.code).toBe("conflict");
    expect(b.requests).toHaveLength(1);
  });

  test("405 and 409 on merge are conflict", async () => {
    for (const code of [405, 409]) {
      const t = setup([
        { status: 200, body: pull() },
        { status: code, body: { message: "x" } },
      ]);
      const r = await t.forge.squashMerge(REPO, 9, opts);
      expect(!r.ok && r.error.code).toBe("conflict");
    }
  });
});
