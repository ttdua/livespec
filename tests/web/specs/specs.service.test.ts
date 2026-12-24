import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { formatSpecDialogId } from "../../../apps/web/src/lib/features/specs/domain.ts";
import { P, SEED, TIGHTEN, scenario, seedCapability, setup } from "./support.ts";

describe("SpecsService.view", () => {
  for (const n of [1, 20]) {
    test(`reads each source once for ${n} requirements and no history`, async () => {
      const s = setup();
      await seedCapability(s, n);
      const view = await s.service.view(P);
      expect(view.capabilities[0]?.requirementCount).toBe(n);
      expect(s.calls).toEqual({ living: 1, locks: 1, openDeltas: 1, names: 1 });
    });
  }

  test("view reads cost the same for 1 and 20 capabilities", async () => {
    const counts: Record<string, number>[] = [];
    for (const n of [1, 20]) {
      const s = setup();
      for (let i = 0; i < n; i++) await seedCapability(s, 1, `cap-${i}`);
      await s.service.view(P);
      counts.push({ ...s.calls });
    }
    expect(counts[0]).toEqual({ living: 1, locks: 1, openDeltas: 1, names: 1 });
    expect(counts[1]).toEqual(counts[0]);
    expect(counts[1]?.["histories"]).toBeUndefined();
  });

  test("an open delta badges the capability, a discard removes it", async () => {
    const s = setup();
    const { cap, reqs } = await seedCapability(s, 1);
    await s.write({
      projectId: P,
      changeId: TIGHTEN,
      op: "change",
      itemId: reqs[0]!,
      content: { capabilityId: cap, name: "Req 1", text: "It SHALL more.", scenarios: [] },
    });
    const badged = await s.service.view(P);
    expect(badged.capabilities[0]?.badges.map((b) => b.name)).toEqual(["tighten-limits"]);
    await s.docs.discard(P, TIGHTEN);
    const clean = await s.service.view(P);
    expect(clean.capabilities[0]?.badges).toEqual([]);
  });
});

describe("SpecsService.item", () => {
  for (const n of [1, 20]) {
    test(`capability with ${n} requirements costs one histories call`, async () => {
      const s = setup();
      const { cap } = await seedCapability(s, n);
      const item = await s.service.item("spec-capability", P, cap);
      expect(item?.title).toBe("rate-limit");
      expect(item?.body).toMatchObject({
        kind: "capability",
        purpose: "Caps requests.",
        paths: ["src/limits/**"],
      });
      expect(item?.related["Requirements"]?.map((r) => r.title)).toHaveLength(n);
      expect(item?.body.history).toHaveLength(n + 1);
      expect(s.calls).toEqual({ living: 1, locks: 1, openDeltas: 1, names: 1, histories: 1 });
    });
  }

  test("requirements come in position order and name their capability", async () => {
    const s = setup();
    const { cap, reqs } = await seedCapability(s, 3);
    const capView = await s.service.item("spec-capability", P, cap);
    expect(capView?.related["Requirements"]?.map((r) => r.title)).toEqual([
      "Req 1",
      "Req 2",
      "Req 3",
    ]);
    const req = await s.service.item("spec-requirement", P, reqs[1]!);
    expect(req?.related["Capability"]?.map((r) => r.title)).toEqual(["rate-limit"]);
    expect(req?.related["Capability"]?.[0]?.ref).toEqual({
      kind: "spec-capability",
      id: formatSpecDialogId(P, cap),
    });
    expect(req?.body.history.map((h) => [h.version, h.changeName])).toEqual([[1, "seed-docs"]]);
  });

  test("a changed requirement lists newest first, named by requirement", async () => {
    const s = setup();
    const { cap, reqs } = await seedCapability(s, 1);
    await s.write({
      projectId: P,
      changeId: TIGHTEN,
      op: "change",
      itemId: reqs[0]!,
      content: { capabilityId: cap, name: "Req 1", text: "It SHALL more.", scenarios: [scenario] },
    });
    s.clock.set(new Date("2026-12-08T00:00:00Z"));
    s.must(await s.docs.applyOnMerge(P, TIGHTEN));
    const item = await s.service.item("spec-capability", P, cap);
    const history = item?.body.history ?? [];
    expect(history.map((h) => [h.itemTitle, h.version, h.changeName])).toEqual([
      ["Req 1", 2, "tighten-limits"],
      ["rate-limit", 1, "seed-docs"],
      ["Req 1", 1, "seed-docs"],
    ]);
  });

  test("the view carries the version number of the item", async () => {
    const s = setup();
    const { cap, reqs } = await seedCapability(s, 1);
    await s.write({
      projectId: P,
      changeId: TIGHTEN,
      op: "change",
      itemId: reqs[0]!,
      content: { capabilityId: cap, name: "Req 1", text: "It SHALL more.", scenarios: [scenario] },
    });
    s.must(await s.docs.applyOnMerge(P, TIGHTEN));
    const item = await s.service.item("spec-requirement", P, reqs[0]!);
    expect(item?.itemVersion).toBe(2);
  });

  test("null for a missing doc, another project and a kind mismatch", async () => {
    const s = setup();
    const { cap } = await seedCapability(s, 1);
    expect(await s.service.item("spec-capability", P, idOf("doc", "nope"))).toBeNull();
    expect(await s.service.item("spec-capability", idOf("project", "other"), cap)).toBeNull();
    expect(await s.service.item("spec-term", P, cap)).toBeNull();
  });

  test("a decision shows its successor and predecessor", async () => {
    const s = setup();
    const second = await s.write({
      projectId: P,
      changeId: SEED,
      op: "add",
      kind: "decision",
      content: { title: "Use files", body: "B", status: "accepted", supersededBy: null },
    });
    const first = await s.write({
      projectId: P,
      changeId: SEED,
      op: "add",
      kind: "decision",
      content: { title: "Use SQLite", body: "B", status: "superseded", supersededBy: second },
    });
    s.must(await s.docs.applyOnMerge(P, SEED));
    const a = await s.service.item("spec-decision", P, first);
    const b = await s.service.item("spec-decision", P, second);
    const successor = Object.values(a?.related ?? {}).flat();
    expect(Object.keys(a?.related ?? {})).toEqual(["Superseded by"]);
    expect(successor).toHaveLength(1);
    expect(Object.keys(b?.related ?? {})).toEqual(["Supersedes"]);
  });
});

describe("SpecsService.view version", () => {
  test("equals version() for the same reads", async () => {
    const s = setup();
    await seedCapability(s, 2);
    expect((await s.service.view(P)).version).toBe(await s.service.version(P));
  });

  test("has the same length for 1 and 20 capabilities", async () => {
    const lengths: number[] = [];
    for (const n of [1, 20]) {
      const s = setup();
      for (let i = 0; i < n; i++) await seedCapability(s, 2, `cap-${i}`);
      lengths.push((await s.service.version(P)).length);
    }
    expect(lengths[1]).toBe(lengths[0]);
    expect(lengths[0]).toBeLessThanOrEqual(64);
  });
});

describe("SpecsService.version", () => {
  test("changes when a delta is written", async () => {
    const s = setup();
    const { cap, reqs } = await seedCapability(s, 1);
    const before = await s.service.version(P);
    await s.write({
      projectId: P,
      changeId: TIGHTEN,
      op: "change",
      itemId: reqs[0]!,
      content: { capabilityId: cap, name: "Req 1", text: "x", scenarios: [] },
    });
    expect(await s.service.version(P)).not.toBe(before);
  });
});
