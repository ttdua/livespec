import { nth } from "../../test/support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { withMarker } from "@livespec/contracts";
import { MARKER, pages, REPO, setup, urlOf } from "./forge-test-kit.ts";

const json = (body: string | undefined): unknown => JSON.parse(body ?? "null");
const issueJson = (extra: object = {}) => ({
  number: 4,
  title: "T",
  body: "b",
  state: "open",
  labels: [],
  html_url: "u",
  ...extra,
});

describe("Gitea labels", () => {
  test("addLabels creates a missing label, then sends ids", async () => {
    const t = setup([
      { status: 200, body: [] },
      { status: 201, body: { id: 9, name: "livespec:x" } },
      { status: 200, body: [] },
    ]);
    const r = await t.forge.addLabels(REPO, 4, ["livespec:x"]);
    expect(r.ok).toBe(true);
    const u0 = urlOf(nth(t.requests, 0).url);
    expect(u0.pathname).toBe("/api/v1/repos/acme/app/labels");
    expect(Object.fromEntries(u0.searchParams)).toEqual({ limit: "50", page: "1" });
    expect(nth(t.requests, 1).method).toBe("POST");
    expect(json(nth(t.requests, 1).body)).toEqual({ name: "livespec:x", color: "#ededed" });
    expect(urlOf(nth(t.requests, 2).url).pathname).toBe("/api/v1/repos/acme/app/issues/4/labels");
    expect(json(nth(t.requests, 2).body)).toEqual({ labels: [9] });
  });

  test("duplicate names use the lowest id and create nothing", async () => {
    const t = setup([
      {
        status: 200,
        body: [
          { id: 7, name: "bug" },
          { id: 3, name: "bug" },
        ],
      },
      { status: 200, body: [] },
    ]);
    await t.forge.addLabels(REPO, 4, ["bug"]);
    expect(t.requests).toHaveLength(2);
    expect(json(nth(t.requests, 1).body)).toEqual({ labels: [3] });
  });

  test("eleven label pages are unavailable and nothing is added", async () => {
    const t = setup(pages(11, () => [{ id: 1, name: "a" }]));
    const r = await t.forge.addLabels(REPO, 4, ["bug"]);
    expect(!r.ok && r.error.code).toBe("unavailable");
    expect(t.requests.some((q) => q.url.includes("/issues/4/labels"))).toBe(false);
  });

  test("createIssue sends label ids and the marker", async () => {
    const t = setup([
      { status: 200, body: [{ id: 7, name: "bug" }] },
      { status: 201, body: issueJson() },
    ]);
    await t.forge.createIssue(REPO, { title: "T", body: "B", labels: ["bug"] });
    expect(json(nth(t.requests, 1).body)).toEqual({
      title: "T",
      body: withMarker(MARKER, "B"),
      labels: [7],
    });
  });

  test("createIssue without labels reads no labels", async () => {
    const t = setup([{ status: 201, body: issueJson() }]);
    await t.forge.createIssue(REPO, { title: "T", body: "B" });
    expect(t.requests).toHaveLength(1);
    expect(json(nth(t.requests, 0).body)).toEqual({ title: "T", body: withMarker(MARKER, "B") });
  });

  test("ensureLabel creates an absent label with #rrggbb", async () => {
    const t = setup([
      { status: 200, body: [] },
      { status: 201, body: { id: 5, name: "livespec:x" } },
    ]);
    const r = await t.forge.ensureLabel(REPO, {
      name: "livespec:x",
      color: "C0FFEE",
      description: "D",
    });
    expect(r.ok).toBe(true);
    expect(json(nth(t.requests, 1).body)).toEqual({
      name: "livespec:x",
      color: "#c0ffee",
      description: "D",
    });
  });

  test("ensureLabel of an existing label creates nothing", async () => {
    const t = setup([{ status: 200, body: [{ id: 5, name: "livespec:x" }] }]);
    const r = await t.forge.ensureLabel(REPO, { name: "livespec:x", color: "c0ffee" });
    expect(r.ok).toBe(true);
    expect(t.requests).toHaveLength(1);
  });

  test("removeLabel deletes by id", async () => {
    const t = setup([
      { status: 200, body: issueJson({ labels: [{ id: 9, name: "livespec:x" }] }) },
      { status: 204 },
    ]);
    const r = await t.forge.removeLabel(REPO, 4, "livespec:x");
    expect(r.ok).toBe(true);
    expect(nth(t.requests, 1).method).toBe("DELETE");
    expect(urlOf(nth(t.requests, 1).url).pathname).toBe("/api/v1/repos/acme/app/issues/4/labels/9");
  });

  test("removeLabel of an absent label succeeds without a delete", async () => {
    const t = setup([{ status: 200, body: issueJson() }]);
    const r = await t.forge.removeLabel(REPO, 4, "livespec:x");
    expect(r.ok).toBe(true);
    expect(t.requests).toHaveLength(1);
  });

  test("removeLabel on an unknown issue is not-found", async () => {
    const t = setup([{ status: 404, body: { message: "x" } }]);
    const r = await t.forge.removeLabel(REPO, 4, "livespec:x");
    expect(!r.ok && r.error.code).toBe("not-found");
  });

  test("comment carries the marker", async () => {
    const t = setup([
      {
        status: 201,
        body: { id: 3, user: { login: "bob" }, body: "x", created_at: "2026-10-21T07:00:00Z" },
      },
    ]);
    const r = await t.forge.comment(REPO, 9, "C");
    expect(r.ok && r.value.id).toBe("3");
    expect(urlOf(nth(t.requests, 0).url).pathname).toBe("/api/v1/repos/acme/app/issues/9/comments");
    expect(json(nth(t.requests, 0).body)).toEqual({ body: withMarker(MARKER, "C") });
  });

  test("closeIssue patches state closed", async () => {
    const t = setup([
      { status: 200, body: issueJson() },
      { status: 200, body: issueJson({ state: "closed" }) },
    ]);
    const r = await t.forge.closeIssue(REPO, 4);
    expect(r.ok).toBe(true);
    expect(nth(t.requests, 1).method).toBe("PATCH");
    expect(json(nth(t.requests, 1).body)).toEqual({ state: "closed" });
  });

  test("closeIssue of a pull request is not-found and writes nothing", async () => {
    const t = setup([{ status: 200, body: issueJson({ pull_request: {} }) }]);
    const r = await t.forge.closeIssue(REPO, 4);
    expect(!r.ok && r.error.code).toBe("not-found");
    expect(t.requests).toHaveLength(1);
  });
});
