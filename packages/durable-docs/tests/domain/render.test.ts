// oxlint-disable unicorn/no-thenable -- Scenario.then is part of the contract
import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { capability, decision, requirement, term } from "../testing/builders.ts";
import { render } from "../../src/domain/render.ts";
import type { DocItem } from "../../src/domain/records.ts";
import { slugify } from "../../src/domain/slug.ts";

const fixture = (name: string) => Bun.file(new URL(`./fixtures/${name}`, import.meta.url)).text();
const contentOf = (files: readonly { path: string; content: string }[], path: string) =>
  files.find((f) => f.path === path)?.content;
const text = (kind: "product" | "constraints", t: string): DocItem => ({
  id: idOf("doc", kind),
  kind,
  version: 1,
  content: { text: t },
});

function sample(): DocItem[] {
  const cap = capability({
    id: idOf("doc", "cap"),
    name: "rate-limit",
    purpose: "Caps requests.",
    paths: ["src/limits/**"],
  });
  const req = requirement({
    capabilityId: cap.id,
    name: "Per-IP cap",
    text: "The API SHALL cap requests per IP.",
    scenarios: [
      {
        name: "rejects 101st request",
        when: ["a client sends 101 requests in a minute"],
        then: ["the 101st request is rejected"],
      },
    ],
  });
  const d5 = decision({ id: idOf("doc", "d5"), number: 5, title: "Newer" });
  const d2 = decision({
    number: 2,
    title: "Use SQLite, not files!",
    body: "Files do not give us transactions.",
    status: "superseded",
    supersededBy: d5.id,
  });
  return [
    cap,
    req,
    d5,
    d2,
    term({ term: "Unit" }),
    term({ term: "Cap" }),
    term({ term: "Ändern" }),
  ];
}

describe("render", () => {
  test("Capability spec layout", async () => {
    expect(contentOf(render(sample()), "specs/rate-limit/spec.md")).toBe(
      await fixture("rate-limit.spec.md"),
    );
  });

  test("Decision file layout", async () => {
    expect(contentOf(render(sample()), "specs/decisions/0002-use-sqlite-not-files.md")).toBe(
      await fixture("0002-use-sqlite-not-files.md"),
    );
  });

  test("slug of non-ascii title", () => {
    expect(slugify("Ünïcode — ✓")).toBe("n-code");
    expect(slugify("!!!")).toBe("decision");
  });

  test("glossary sorted by code point", () => {
    expect(contentOf(render(sample()), "specs/glossary.md")).toBe(
      "# Glossary\n\n- **Cap**: A unit of work.\n- **Unit**: A unit of work.\n- **Ändern**: A unit of work.\n",
    );
  });

  test("Rendering twice gives identical bytes", () => {
    expect(render(sample())).toEqual(render(sample()));
  });

  test("shuffled input order gives identical output", () => {
    const docs = sample();
    expect(render(docs.toReversed())).toEqual(render(docs));
  });

  test("render does not mutate its input", () => {
    const docs = sample();
    const copy = structuredClone(docs);
    render(docs);
    expect(docs).toEqual(copy);
  });

  test("CRLF input is normalised", () => {
    const files = render([text("product", "a\r\nb\r\n\r\n")]);
    expect(contentOf(files, "specs/product.md")).toBe("a\nb\n");
  });

  test("trailing whitespace is normalised", () => {
    const cap = capability({ name: "x", purpose: "Why.  \n\n" });
    const req = requirement({ capabilityId: cap.id, text: "The API SHALL.   \n" });
    const out = contentOf(render([cap, req]), "specs/x/spec.md") ?? "";
    expect(out).toContain("Why.\n\n## Requirements");
    expect(out).toContain("The API SHALL.\n\n#### Scenario");
    expect(out.endsWith("\n")).toBe(true);
    expect(out.endsWith("\n\n")).toBe(false);
  });

  test("files sorted by path", () => {
    const paths = render(sample()).map((f) => f.path);
    expect(paths).toEqual([
      "specs/decisions/0002-use-sqlite-not-files.md",
      "specs/decisions/0005-newer.md",
      "specs/glossary.md",
      "specs/rate-limit/spec.md",
    ]);
  });

  test("no glossary file when no term", () => {
    expect(render([text("constraints", "C.")]).map((f) => f.path)).toEqual([
      "specs/constraints.md",
    ]);
  });

  test("no front matter when paths empty; empty purpose omitted", () => {
    const out = contentOf(render([capability({ name: "x" })]), "specs/x/spec.md");
    expect(out).toBe("# x Specification\n\n## Purpose\n\n## Requirements\n");
  });

  test("requirements ordered by position then id", () => {
    const cap = capability({ name: "x" });
    const b = requirement({ id: idOf("doc", "b"), capabilityId: cap.id, name: "B", position: 1 });
    const a = requirement({ id: idOf("doc", "a"), capabilityId: cap.id, name: "A", position: 1 });
    const z = requirement({ id: idOf("doc", "z"), capabilityId: cap.id, name: "Z", position: 0 });
    const out = contentOf(render([cap, b, a, z]), "specs/x/spec.md") ?? "";
    const order = [...out.matchAll(/### Requirement: (\w)/g)].map((m) => m[1]);
    expect(order).toEqual(["Z", "A", "B"]);
  });

  test("unknown successor omits superseded_by", () => {
    const d = decision({ number: 1, status: "superseded", supersededBy: idOf("doc", "nope") });
    expect(contentOf(render([d]), "specs/decisions/0001-use-sqlite.md")).not.toContain(
      "superseded_by",
    );
  });
});
