import type { DocItem } from "./records.ts";
import { assertNever } from "./exhaustive.ts";
import { slugify } from "./slug.ts";

/** Rendered `specs/` path of an item; a requirement's path uses its capability name. */
export function pathOf(item: DocItem, docs: readonly DocItem[]): string {
  switch (item.kind) {
    case "capability":
      return `specs/${item.content.name}/spec.md`;
    case "requirement": {
      const cap = docs.find((d) => d.kind === "capability" && d.id === item.content.capabilityId);
      const owner = cap?.kind === "capability" ? cap.content.name : item.content.capabilityId;
      return `specs/${owner}/spec.md`;
    }
    case "product":
      return "specs/product.md";
    case "constraints":
      return "specs/constraints.md";
    case "glossary-term":
      return "specs/glossary.md";
    case "decision":
      return `specs/decisions/${String(item.content.number).padStart(4, "0")}-${slugify(item.content.title)}.md`;
    default:
      return assertNever(item);
  }
}
