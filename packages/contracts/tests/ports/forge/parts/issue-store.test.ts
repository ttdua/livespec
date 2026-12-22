import { describe, expect, test } from "bun:test";
import { IssueStore } from "../../../../src/ports/forge/parts/issue-store.ts";

function store() {
  let n = 0;
  return new IssueStore(
    () => ++n,
    (k) => `https://x/issues/${k}`,
  );
}
const comment = { id: "c1", author: "a", body: "b", createdAt: new Date(0) };

describe("IssueStore", () => {
  test("create then get", () => {
    const s = store();
    const created = s.create({ title: "T", body: "B" }, "B");
    const got = s.get(created.number);
    expect(got.ok && got.value.title).toBe("T");
    expect(created.url).toBe("https://x/issues/1");
  });

  test("unknown number is not found for every operation", () => {
    const s = store();
    const codes = [
      s.get(9),
      s.addLabels(9, ["a"]),
      s.removeLabel(9, "a"),
      s.addComment(9, comment),
      s.close(9),
    ].map((r) => (r.ok ? "ok" : r.error.code));
    expect(codes).toEqual(Array.from({ length: 5 }, () => "not-found" as const));
  });

  test("listOpen skips closed issues", () => {
    const s = store();
    const a = s.create({ title: "A", body: "" }, "");
    const b = s.create({ title: "B", body: "" }, "");
    s.close(a.number);
    expect(s.listOpen().map((i) => i.number)).toEqual([b.number]);
  });

  test("search is a case-insensitive substring match on title and body", () => {
    const s = store();
    const a = s.create({ title: "Hello World", body: "x" }, "x");
    const b = s.create({ title: "other", body: "needs WORLD peace" }, "needs WORLD peace");
    s.create({ title: "none", body: "none" }, "none");
    expect(s.search("world").map((i) => i.number)).toEqual([a.number, b.number]);
  });

  test("adding a label that was not ensured creates it implicitly", () => {
    const s = store();
    const i = s.create({ title: "T", body: "" }, "");
    s.addLabels(i.number, ["new"]);
    s.addLabels(i.number, ["new"]);
    const got = s.get(i.number);
    expect(got.ok && got.value.labels).toEqual(["new"]);
    expect(s.labelNames()).toContain("new");
  });

  test("ensureLabel twice is fine and removeLabel removes", () => {
    const s = store();
    const i = s.create({ title: "T", body: "" }, "");
    s.ensureLabel({ name: "l", color: "fff" });
    s.ensureLabel({ name: "l", color: "fff" });
    s.addLabels(i.number, ["l"]);
    s.removeLabel(i.number, "l");
    const got = s.get(i.number);
    expect(got.ok && got.value.labels).toEqual([]);
  });

  test("close twice is idempotent", () => {
    const s = store();
    const i = s.create({ title: "T", body: "" }, "");
    expect(s.close(i.number).ok).toBe(true);
    expect(s.close(i.number).ok).toBe(true);
    const got = s.get(i.number);
    expect(got.ok && got.value.state).toBe("closed");
  });

  test("addComment appends in order", () => {
    const s = store();
    const i = s.create({ title: "T", body: "" }, "");
    s.addComment(i.number, comment);
    s.addComment(i.number, { ...comment, id: "c2" });
    const got = s.get(i.number);
    expect(got.ok && got.value.comments.map((c) => c.id)).toEqual(["c1", "c2"]);
  });
});
