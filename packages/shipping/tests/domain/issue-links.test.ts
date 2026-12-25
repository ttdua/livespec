import { describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import { closingOf, linkedChanges, type LinkableChange } from "../../src/domain/issue-links.ts";

const change = (name: string, stage: LinkableChange["stage"]): LinkableChange => ({
  id: idOf("change", `id-${name}`),
  name,
  stage,
});
const idOfName = (name: string): ChangeId => idOf("change", `id-${name}`);
const linking = (names: readonly string[], n = 12) =>
  new Map(names.map((name) => [idOfName(name), [n]] as const));
const issue = (...labels: string[]) => ({ number: 12, labels });

describe("closing issues after a merge", () => {
  test("Last change closes the issue", () => {
    const links = linking(["a", "b"]);
    const a = change("a", "merged");
    expect(closingOf(issue(), [a, change("b", "started")], links, a.id)).toEqual({
      number: 12,
      closes: false,
      keptOpenBy: ["b"],
    });
    const b = change("b", "merged");
    expect(closingOf(issue(), [a, b], links, b.id)).toEqual({
      number: 12,
      closes: true,
      keptOpenBy: [],
    });
    expect(linkedChanges(issue(), [a, b], links)).toEqual([a, b]);
  });

  test.each(["not-started", "started"] as const)(
    "Issue with another open change stays open (%s)",
    (stage) => {
      const changes = [change("a", "merged"), change("c", stage)];
      expect(closingOf(issue("livespec:c"), changes, linking(["a"]), idOfName("a"))).toEqual({
        number: 12,
        closes: false,
        keptOpenBy: ["c"],
      });
    },
  );

  test("Issue created by a Shaping", () => {
    const a = change("per-ip-cap", "merged");
    expect(closingOf(issue("livespec:per-ip-cap"), [a], new Map(), a.id).closes).toBe(true);
  });

  test("Abandoned change does not keep an issue open", () => {
    const changes = [change("a", "merged"), change("b", "abandoned")];
    expect(closingOf(issue(), changes, linking(["a", "b"]), idOfName("a")).closes).toBe(true);
  });

  test.each(["livespec:old-name", "livespec:", "livespec:C", "Livespec:c", "c", "xlivespec:c"])(
    "Label of an unknown change (%s)",
    (label) => {
      const changes = [change("a", "merged"), change("c", "started")];
      expect(closingOf(issue(label), changes, linking(["a"]), idOfName("a"))).toEqual({
        number: 12,
        closes: true,
        keptOpenBy: [],
      });
    },
  );

  test("the change itself counts as merged before its merge", () => {
    const a = change("a", "started");
    expect(closingOf(issue("livespec:a"), [a], linking(["a"]), a.id).closes).toBe(true);
  });

  test("links to other issues do not count, and a change linked twice is named once", () => {
    const changes = [change("a", "merged"), change("b", "started"), change("c", "started")];
    const links = new Map([
      [idOfName("a"), [12]],
      [idOfName("b"), [13]],
      [idOfName("c"), [12, 13]],
    ]);
    expect(closingOf(issue("livespec:c"), changes, links, idOfName("a")).keptOpenBy).toEqual(["c"]);
  });
});
