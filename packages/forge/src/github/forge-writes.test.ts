import { nth } from "../../test/support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { MARKER, REPO, setup, urlOf } from "./forge-test-kit.ts";

const issue = (extra: object = {}) => ({
  number: 7,
  title: "T",
  body: "b",
  state: "open",
  labels: [],
  html_url: "https://github.com/acme/app/issues/7",
  ...extra,
});
const commentJson = {
  id: 5,
  user: { login: "bob" },
  body: "c",
  created_at: "2026-10-21T07:00:00Z",
};
const json = (r: { body: string | undefined }): unknown => JSON.parse(r.body ?? "null");
const label = { name: "livespec:x", color: "ededed" };

describe("issue writes", () => {
  test("createIssue sends the marker and labels", async () => {
    const t = setup([{ status: 201, body: issue() }]);
    const r = await t.forge.createIssue(REPO, { title: "T", body: "B", labels: ["a"] });
    expect(r.ok && r.value.number).toBe(7);
    expect(nth(t.requests, 0).method).toBe("POST");
    expect(urlOf(nth(t.requests, 0).url).pathname).toBe("/repos/acme/app/issues");
    expect(json(nth(t.requests, 0))).toEqual({ title: "T", body: `${MARKER}\n\nB`, labels: ["a"] });
  });

  test("ensureLabel: 201 ok, already_exists ok, other 422 invalid", async () => {
    const created = setup([{ status: 201, body: {} }]);
    expect((await created.forge.ensureLabel(REPO, label)).ok).toBe(true);
    const exists = setup([{ status: 422, body: { errors: [{ code: "already_exists" }] } }]);
    expect((await exists.forge.ensureLabel(REPO, label)).ok).toBe(true);
    expect(exists.requests).toHaveLength(1);
    const other = setup([{ status: 422, body: { message: "x", errors: [{ code: "invalid" }] } }]);
    const r = await other.forge.ensureLabel(REPO, label);
    expect(!r.ok && r.error.code).toBe("invalid");
  });

  test("addLabels posts the labels", async () => {
    const t = setup([{ status: 200, body: [] }]);
    expect((await t.forge.addLabels(REPO, 7, ["a", "b"])).ok).toBe(true);
    expect(urlOf(nth(t.requests, 0).url).pathname).toBe("/repos/acme/app/issues/7/labels");
    expect(json(nth(t.requests, 0))).toEqual({ labels: ["a", "b"] });
  });

  test("removeLabel encodes the label; 404 then issue 200 is ok", async () => {
    const t = setup([
      { status: 404, body: { message: "Label does not exist" } },
      { status: 200, body: issue() },
    ]);
    expect((await t.forge.removeLabel(REPO, 7, "livespec:x")).ok).toBe(true);
    expect(nth(t.requests, 0).method).toBe("DELETE");
    expect(nth(t.requests, 0).url).toBe(
      "https://api.github.com/repos/acme/app/issues/7/labels/livespec%3Ax",
    );
    expect(nth(t.requests, 1).method).toBe("GET");
  });

  test("removeLabel: 404 then issue 404 is not-found", async () => {
    const t = setup([{ status: 404 }, { status: 404 }]);
    const r = await t.forge.removeLabel(REPO, 7, "x");
    expect(!r.ok && r.error.code).toBe("not-found");
  });

  test("removeLabel success sends one request", async () => {
    const t = setup([{ status: 200, body: [] }]);
    expect((await t.forge.removeLabel(REPO, 7, "x")).ok).toBe(true);
    expect(t.requests).toHaveLength(1);
  });

  test("comment carries the marker, on issues and pull requests alike", async () => {
    const t = setup([
      { status: 201, body: commentJson },
      { status: 201, body: commentJson },
    ]);
    const r = await t.forge.comment(REPO, 7, "C");
    expect(r.ok && r.value.id).toBe("5");
    expect(json(nth(t.requests, 0))).toEqual({ body: `${MARKER}\n\nC` });
    await t.forge.comment(REPO, 9, "C");
    expect(urlOf(nth(t.requests, 1).url).pathname).toBe("/repos/acme/app/issues/9/comments");
  });

  test("closeIssue reads then patches", async () => {
    const t = setup([
      { status: 200, body: issue() },
      { status: 200, body: issue({ state: "closed" }) },
    ]);
    expect((await t.forge.closeIssue(REPO, 7)).ok).toBe(true);
    expect(t.requests.map((r) => r.method)).toEqual(["GET", "PATCH"]);
    expect(json(nth(t.requests, 1))).toEqual({ state: "closed", state_reason: "completed" });
  });

  test("closeIssue on a pull request is not-found and sends no PATCH", async () => {
    const t = setup([{ status: 200, body: issue({ pull_request: {} }) }]);
    const r = await t.forge.closeIssue(REPO, 7);
    expect(!r.ok && r.error.code).toBe("not-found");
    expect(t.requests).toHaveLength(1);
  });
});
