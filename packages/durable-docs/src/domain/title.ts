import { assertNever } from "./exhaustive.ts";
import type { VersionContent } from "./records.ts";

/** Title under which an item is shown and referenced. */
export function docItemTitle(item: VersionContent): string {
  switch (item.kind) {
    case "capability":
    case "requirement":
      return item.content.name;
    case "product":
      return "Product";
    case "constraints":
      return "Constraints";
    case "glossary-term":
      return item.content.term;
    case "decision":
      return `${item.content.number}. ${item.content.title}`;
    default:
      return assertNever(item);
  }
}
