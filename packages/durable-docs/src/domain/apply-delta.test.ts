import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { docItem } from "./content.ts";
import type { DocItem } from "./records.ts";
import { applyDelta } from "./apply-delta.ts";
import { capability, decision, deltaOp, requirement, term } from "./builders.ts";

const id = (n: string) => idOf("doc", n);

describe("applyDelta", () => {
  test("add appears with version 0", () => {
    const t = term({ id: id("t1") });
    const out = applyDelta(
      [],
      [deltaOp({ itemId: t.id, kind: "glossary-term", op: "add", content: t.content })],
    );
    expect(out).toEqual([{ ...t, version: 0 } satisfies DocItem]);
  });

  test("change replaces content and keeps version", () => {
    const t = term({ id: id("t1"), version: 3 });
    const content = { term: "Change", definition: "New." };
    const out = applyDelta(
      [t],
      [deltaOp({ itemId: t.id, kind: "glossary-term", op: "change", content })],
    );
    expect(out).toEqual([docItem(t.id, t.kind, t.version, content)]);
  });

  test("remove drops item", () => {
    const t = term({ id: id("t1") });
    expect(
      applyDelta([t], [deltaOp({ itemId: t.id, kind: "glossary-term", op: "remove" })]),
    ).toEqual([]);
  });

  test("removing a capability drops its living and pending requirements", () => {
    const cap = capability({ id: id("c1") });
    const other = capability({ id: id("c2"), name: "other" });
    const living = requirement({ id: id("r1"), capabilityId: cap.id });
    const kept = requirement({ id: id("r2"), capabilityId: other.id });
    const pending = requirement({ id: id("r3"), capabilityId: cap.id });
    const out = applyDelta(
      [cap, other, living, kept],
      [
        deltaOp({ itemId: cap.id, kind: "capability", op: "remove", requirementBases: [], seq: 1 }),
        deltaOp({
          itemId: pending.id,
          kind: "requirement",
          op: "add",
          content: pending.content,
          seq: 2,
        }),
      ],
    );
    expect(out.map((i) => i.id)).toEqual([other.id, kept.id]);
  });

  test("requirements keep the stored position", () => {
    const cap = capability({ id: id("c1") });
    const r = requirement({ id: id("r1"), capabilityId: cap.id, position: 1 });
    const added = requirement({ id: id("r2"), capabilityId: cap.id, position: 7 });
    const out = applyDelta(
      [cap, r],
      [deltaOp({ itemId: added.id, kind: "requirement", op: "add", content: added.content })],
    );
    const found = out.find((i) => i.id === added.id);
    expect(found?.kind === "requirement" && found.content.position).toBe(7);
  });

  test("added decisions are numbered max + 1 in seq order", () => {
    const d = decision({ id: id("d1"), number: 4 });
    const content = (title: string) => ({
      title,
      body: "b",
      status: "accepted" as const,
      supersededBy: null,
    });
    const out = applyDelta(
      [d],
      [
        deltaOp({
          itemId: id("d3"),
          kind: "decision",
          op: "add",
          content: content("Second"),
          seq: 2,
        }),
        deltaOp({
          itemId: id("d2"),
          kind: "decision",
          op: "add",
          content: content("First"),
          seq: 1,
        }),
      ],
    );
    const nums = Object.fromEntries(
      out.flatMap((i) => (i.kind === "decision" ? [[i.id, i.content.number]] : [])),
    );
    expect(nums).toEqual({ d1: 4, d2: 5, d3: 6 });
  });

  test("superseding a living decision by a pending one keeps its number", () => {
    const d = decision({ id: id("d1"), number: 2 });
    const out = applyDelta(
      [d],
      [
        deltaOp({
          itemId: id("d2"),
          kind: "decision",
          op: "add",
          content: { title: "New", body: "b", status: "accepted", supersededBy: null },
          seq: 1,
        }),
        deltaOp({
          itemId: d.id,
          kind: "decision",
          op: "change",
          content: { ...d.content, status: "superseded", supersededBy: id("d2") },
          seq: 2,
        }),
      ],
    );
    const old = out.find((i) => i.id === d.id);
    expect(old?.kind === "decision" && old.content).toMatchObject({
      number: 2,
      status: "superseded",
      supersededBy: "d2",
    });
    const added = out.find((i) => i.id === id("d2"));
    expect(added?.kind === "decision" && added.content.number).toBe(3);
  });

  test("change or remove of an item absent from living is a defect", () => {
    const t = term({ id: id("t1") });
    for (const op of ["change", "remove"] as const) {
      expect(() =>
        applyDelta(
          [],
          [
            deltaOp({
              itemId: t.id,
              kind: "glossary-term",
              op,
              content: op === "change" ? t.content : null,
            }),
          ],
        ),
      ).toThrow();
    }
  });

  test("decision change without a stored number is a defect", () => {
    const d = decision({ id: id("d1"), number: 2 });
    expect(() =>
      applyDelta(
        [d],
        [
          deltaOp({
            itemId: d.id,
            kind: "decision",
            op: "change",
            content: { title: "x", body: "b", status: "accepted", supersededBy: null },
          }),
        ],
      ),
    ).toThrow();
  });

  test("living order does not change output order", () => {
    const a = capability({ id: id("a"), name: "a" });
    const b = capability({ id: id("b"), name: "b" });
    const t = term({ id: id("t") });
    expect(applyDelta([t, b, a], [])).toEqual(applyDelta([a, t, b], []));
    expect(applyDelta([t, b, a], []).map((i) => i.id)).toEqual([a.id, b.id, t.id]);
  });
});
