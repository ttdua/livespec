import type { CapabilityTag } from "@livespec/contracts";

type InferenceRule = { readonly tag: CapabilityTag; readonly matches: (file: string) => boolean };

const FRONTEND_EXTENSIONS = [".svelte", ".css", ".scss", ".tsx", ".jsx", ".html"];

// Mirrors the decider rules inference table; the packages must not depend on each other.
const INFERENCE_RULES: readonly InferenceRule[] = [
  { tag: "frontend", matches: (file) => FRONTEND_EXTENSIONS.some((ext) => file.endsWith(ext)) },
  {
    tag: "data",
    matches: (file) => file.endsWith(".sql") || file.split("/").includes("migrations"),
  },
  {
    tag: "infrastructure",
    matches: (file) =>
      file.split("/").at(-1) === "Dockerfile" ||
      /(^|\/)\.github\/workflows\//.test(file) ||
      file.endsWith(".sh"),
  },
];

/** Tags inferred from unit files: distinct, in first-appearance order. */
export function inferTags(files: readonly string[]): readonly CapabilityTag[] {
  const tags = new Set<CapabilityTag>();
  for (const file of files) {
    for (const rule of INFERENCE_RULES) {
      if (rule.matches(file)) tags.add(rule.tag);
    }
  }
  return [...tags];
}

/** Whether two tag lists name the same capabilities, in any order. */
export const sameTags = (a: readonly CapabilityTag[], b: readonly CapabilityTag[]): boolean =>
  new Set(a).size === new Set(b).size && a.every((tag) => b.includes(tag));
