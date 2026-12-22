import { describe, expect, test } from "bun:test";
import { PullStore } from "../../../../src/ports/forge/parts/pull-store.ts";

function store() {
  let n = 0;
  const heads = new Map([["feat", "sha-1"]]);
  return new PullStore(
    () => ++n,
    (k) => `https://x/pull/${k}`,
    (b) => heads.get(b),
  );
}
const NEW = { title: "T", body: "B", head: "feat", base: "main" };
const created = (s: PullStore) => {
  const r = s.create(NEW, "B");
  if (!r.ok) throw new Error("create failed");
  return r.value;
};

describe("PullStore", () => {
  test("create takes the head sha from the branch map", () => {
    const pr = created(store());
    expect(pr).toMatchObject({ headSha: "sha-1", state: "open", url: "https://x/pull/1" });
  });

  test("create with an unknown head branch is invalid", () => {
    const r = store().create({ ...NEW, head: "nope" }, "B");
    expect(!r.ok && r.error.code).toBe("invalid");
  });

  test("update changes only the given fields", () => {
    const s = store();
    const pr = created(s);
    const r = s.update(pr.number, { title: "New" }, undefined);
    expect(r.ok && [r.value.title, r.value.body]).toEqual(["New", "B"]);
    const r2 = s.update(pr.number, { body: "Q" }, "Q");
    expect(r2.ok && r2.value.body).toBe("Q");
  });

  test("unknown number is not found for every operation", () => {
    const s = store();
    const codes = [
      s.get(9),
      s.update(9, {}, undefined),
      s.close(9),
      s.addComment(9, { id: "c", author: "a", body: "b", createdAt: new Date(0) }),
      s.setChecks(9, []),
      s.checks(9),
      s.squashMerge(9, "sha-1"),
    ].map((r) => (r.ok ? "ok" : r.error.code));
    expect(codes).toEqual(Array.from({ length: 7 }, () => "not-found" as const));
  });

  test("close marks an open pull request closed", () => {
    const s = store();
    const pr = created(s);
    s.close(pr.number);
    const got = s.get(pr.number);
    expect(got.ok && got.value.state).toBe("closed");
  });

  test("addComment shows up in get", () => {
    const s = store();
    const pr = created(s);
    s.addComment(pr.number, { id: "c1", author: "a", body: "b", createdAt: new Date(0) });
    const got = s.get(pr.number);
    expect(got.ok && got.value.comments.length).toBe(1);
  });

  test("checks: none without runs, failure > pending > success", () => {
    const s = store();
    const { number } = created(s);
    const state = () => {
      const r = s.checks(number);
      return r.ok ? r.value.state : "error";
    };
    expect(state()).toBe("none");
    s.setChecks(number, [{ name: "a", state: "success" }]);
    expect(state()).toBe("success");
    s.setChecks(number, [
      { name: "a", state: "success" },
      { name: "b", state: "pending" },
    ]);
    expect(state()).toBe("pending");
    s.setChecks(number, [
      { name: "b", state: "pending" },
      { name: "c", state: "failure" },
    ]);
    expect(state()).toBe("failure");
  });

  test("squashMerge needs an open pull request at the expected head", () => {
    const s = store();
    const { number } = created(s);
    const wrong = s.squashMerge(number, "other");
    expect(!wrong.ok && wrong.error.code).toBe("conflict");
    const merged = s.squashMerge(number, "sha-1");
    expect(merged.ok && merged.value.sha).toBe(`squash-${number}`);
    const again = s.squashMerge(number, "sha-1");
    expect(!again.ok && again.error.code).toBe("conflict");
    const got = s.get(number);
    expect(got.ok && got.value.state).toBe("merged");
  });

  test("squashMerge on a closed pull request conflicts", () => {
    const s = store();
    const { number } = created(s);
    s.close(number);
    const r = s.squashMerge(number, "sha-1");
    expect(!r.ok && r.error.code).toBe("conflict");
  });
});
