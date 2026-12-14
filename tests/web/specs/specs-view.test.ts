import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { DocItem } from "@livespec/durable-docs";
import { capability, decision, requirement, term } from "@livespec/durable-docs/testing";
import {
  buildSpecsView,
  formatSpecDialogId,
} from "../../../apps/web/src/lib/features/specs/domain.ts";

const projectId = idOf("project", "p1");
const rid = (id: string) => formatSpecDialogId(projectId, idOf("doc", id));

describe("buildSpecsView", () => {
  test("an empty project has empty lists and null texts", () => {
    expect(buildSpecsView(projectId, [], new Map(), "v")).toEqual({
      projectId: "p1",
      version: "v",
      capabilities: [],
      product: null,
      constraints: null,
      glossary: [],
      decisions: [],
    });
  });

  test("capabilities are in name order with a requirement count label", () => {
    const z = capability({ id: idOf("doc", "z"), name: "zeta", purpose: "Z." });
    const rl = capability({ id: idOf("doc", "rl"), name: "rate-limit", purpose: "Caps requests." });
    const items: DocItem[] = [
      z,
      rl,
      requirement({ id: idOf("doc", "r1"), capabilityId: rl.id }),
      requirement({ id: idOf("doc", "r2"), capabilityId: rl.id, name: "Burst" }),
      requirement({ id: idOf("doc", "r3"), capabilityId: z.id }),
    ];
    const view = buildSpecsView(projectId, items, new Map(), "v");
    expect(view.capabilities.map((c) => c.name)).toEqual(["rate-limit", "zeta"]);
    expect(view.capabilities[0]).toEqual({
      id: rid("rl"),
      name: "rate-limit",
      purpose: "Caps requests.",
      requirementCount: 2,
      countLabel: "2 requirements",
      badges: [],
    });
    expect(view.capabilities[1]?.countLabel).toBe("1 requirement");
  });

  test("product and constraints show their first line", () => {
    const items: DocItem[] = [
      { id: idOf("doc", "pr"), kind: "product", version: 1, content: { text: "First\nSecond" } },
      { id: idOf("doc", "co"), kind: "constraints", version: 1, content: { text: "Only" } },
    ];
    const view = buildSpecsView(projectId, items, new Map(), "v");
    expect(view.product).toEqual({ id: rid("pr"), firstLine: "First", badges: [] });
    expect(view.constraints?.firstLine).toBe("Only");
  });

  test("terms are in term order by code point", () => {
    const items: DocItem[] = [
      term({ id: idOf("doc", "u"), term: "Unit", definition: "u" }),
      term({ id: idOf("doc", "c"), term: "Cap", definition: "c" }),
    ];
    const view = buildSpecsView(projectId, items, new Map(), "v");
    expect(view.glossary.map((t) => t.term)).toEqual(["Cap", "Unit"]);
    expect(view.glossary[0]).toEqual({ id: rid("c"), term: "Cap", definition: "c", badges: [] });
  });

  test("decisions are in number order with the successor number", () => {
    const d2 = decision({ id: idOf("doc", "d2"), number: 2, title: "Use files" });
    const d1 = decision({
      id: idOf("doc", "d1"),
      number: 1,
      status: "superseded",
      supersededBy: d2.id,
    });
    const view = buildSpecsView(projectId, [d2, d1], new Map(), "v");
    expect(view.decisions.map((d) => [d.number, d.status, d.successorNumber])).toEqual([
      [1, "superseded", 2],
      [2, "accepted", null],
    ]);
  });

  test("badges are attached to rows", () => {
    const t = term({ id: idOf("doc", "t") });
    const badge = { changeId: "c1", name: "a-change" };
    const view = buildSpecsView(projectId, [t], new Map([[t.id, [badge]]]), "v");
    expect(view.glossary[0]?.badges).toEqual([badge]);
  });
});
