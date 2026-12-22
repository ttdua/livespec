import { describe, expect, test } from "bun:test";
import { isRecord } from "@livespec/contracts";
import { buildKit } from "../testing/service-kit.ts";

const draft = {
  id: "typesafe",
  url: "https://api.typesafe.ai/v1/systemone",
  model: "jev-latest",
  keyEnv: "TYPESAFE_API_KEY",
  timeoutMs: 1500,
};

const issueFields = (r: { ok: boolean; error?: unknown }) => {
  const issues = isRecord(r.error) ? r.error["issues"] : undefined;
  return Array.isArray(issues) ? issues.map((i) => (isRecord(i) ? i["field"] : undefined)) : [];
};

describe("entry management", () => {
  test("a valid entry is added at the next position, enabled", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.addEntry(draft);
    expect(r.ok && [r.value.position, r.value.enabled]).toEqual([1, true]);
    expect((await k.list.listDeciders()).entries.map((e) => e.id)).toEqual(["A", "typesafe"]);
  });

  test("plain HTTP to a remote host is refused on the url field", async () => {
    const k = await buildKit({ entryIds: [] });
    const r = await k.list.addEntry({ ...draft, url: "http://decider.example.com/v1" });
    expect(!r.ok && r.error.code).toBe("invalid-entry");
    expect(issueFields(r)).toEqual(["url"]);
  });

  test("loopback HTTP is accepted", async () => {
    const k = await buildKit({ entryIds: [] });
    expect((await k.list.addEntry({ ...draft, url: "http://127.0.0.1:8080/v1" })).ok).toBe(true);
  });

  test("credentials in the URL, a bad key name, an empty model and timeout 0 are refused", async () => {
    const k = await buildKit({ entryIds: [] });
    const a = await k.list.addEntry({ ...draft, url: "https://user:secret@api.example.com/v1" });
    const b = await k.list.addEntry({ ...draft, keyEnv: "my key" });
    const c = await k.list.addEntry({ ...draft, model: "", timeoutMs: 0 });
    expect([issueFields(a), issueFields(b), issueFields(c)]).toEqual([
      ["url"],
      ["keyEnv"],
      ["model", "timeoutMs"],
    ]);
    expect((await k.list.listDeciders()).entries).toEqual([]);
  });

  test("a duplicate id is entry-exists and the list is unchanged", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.addEntry({ ...draft, id: "A" });
    expect(!r.ok && r.error.code).toBe("entry-exists");
    expect((await k.list.listDeciders()).entries).toHaveLength(1);
  });

  test("edit, disable, move first and remove are stored in position order", async () => {
    const k = await buildKit({ entryIds: ["A", "B", "C"] });
    const edited = await k.list.editEntry("B", { model: "new-model", timeoutMs: 900 });
    expect(edited.ok && [edited.value.model, edited.value.position, edited.value.enabled]).toEqual([
      "new-model",
      1,
      true,
    ]);
    await k.list.setEnabled("B", false);
    await k.list.reorderEntries(["C", "A", "B"]);
    let listed = (await k.list.listDeciders()).entries;
    expect(listed.map((e) => [e.id, e.enabled])).toEqual([
      ["C", true],
      ["A", true],
      ["B", false],
    ]);
    expect(listed[2]?.model).toBe("new-model");
    await k.list.removeEntry("B");
    listed = (await k.list.listDeciders()).entries;
    expect(listed.map((e) => e.id)).toEqual(["C", "A"]);
  });

  test("an invalid edit is refused and leaves the entry", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const r = await k.list.editEntry("A", { timeoutMs: -1 });
    expect(!r.ok && r.error.code).toBe("invalid-entry");
    expect((await k.list.listDeciders()).entries[0]?.timeoutMs).toBe(5000);
  });

  test("unknown ids are not-found", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    const codes = [
      await k.list.editEntry("zz", {}),
      await k.list.setEnabled("zz", true),
      await k.list.removeEntry("zz"),
      await k.list.reorderEntries(["A", "zz"]),
    ].map((r) => !r.ok && r.error.code);
    expect(codes).toEqual(["not-found", "not-found", "not-found", "not-found"]);
  });

  test("the strategy is set", async () => {
    const k = await buildKit({ entryIds: [] });
    await k.list.setStrategy("random");
    expect((await k.list.listDeciders()).strategy).toBe("random");
  });

  test("rules is not listed and cannot be removed", async () => {
    const k = await buildKit({ entryIds: ["A"] });
    expect((await k.list.listDeciders()).entries.map((e) => e.id)).not.toContain("rules");
    const r = await k.list.removeEntry("rules");
    expect(!r.ok && r.error.code).toBe("not-found");
  });

  test("adding an entry with the reserved id rules is refused on id", async () => {
    const k = await buildKit({ entryIds: [] });
    const r = await k.list.addEntry({ ...draft, id: "rules" });
    expect(!r.ok && r.error.code).toBe("invalid-entry");
    expect(!r.ok && r.error.code === "invalid-entry" && r.error.issues.map((i) => i.field)).toEqual(
      ["id"],
    );
    expect((await k.list.listDeciders()).entries).toHaveLength(0);
  });

  test("a partial reorder keeps unlisted entries after the listed ones with distinct positions", async () => {
    const k = await buildKit({ entryIds: ["A", "B", "C"] });
    const r = await k.list.reorderEntries(["C"]);
    expect(r.ok).toBe(true);
    expect((await k.list.listDeciders()).entries.map((e) => [e.id, e.position])).toEqual([
      ["C", 0],
      ["A", 1],
      ["B", 2],
    ]);
  });

  test("concurrent adds get distinct positions", async () => {
    const k = await buildKit({ entryIds: [] });
    await Promise.all(["x", "y", "z"].map((id) => k.list.addEntry({ ...draft, id })));
    expect((await k.list.listDeciders()).entries.map((e) => [e.id, e.position])).toEqual([
      ["x", 0],
      ["y", 1],
      ["z", 2],
    ]);
  });
});
