import type { CapabilityTag, Scored, TagNeed } from "@livespec/contracts";
import { assertNever } from "./exhaustive.ts";
import {
  type ImplementerWork,
  type MainWork,
  RETRY_FROM_ROUND,
  type ReviewerPersona,
  type ReviewerWork,
  type ShapingWork,
  type Work,
} from "./work.ts";

type InferenceRule = { readonly tag: CapabilityTag; readonly matches: (file: string) => boolean };

const FRONTEND_EXTENSIONS = [".svelte", ".css", ".scss", ".tsx", ".jsx", ".html"];

const INFERENCE_RULES: readonly InferenceRule[] = [
  {
    tag: "frontend",
    matches: (file) => FRONTEND_EXTENSIONS.some((ext) => file.endsWith(ext)),
  },
  {
    tag: "data",
    matches: isDataFile,
  },
  {
    tag: "infrastructure",
    matches: (file) =>
      file.split("/").at(-1) === "Dockerfile" ||
      /(^|\/)\.github\/workflows\//.test(file) ||
      file.endsWith(".sh"),
  },
];

/** Whether a file is a data file: a `.sql` file or one under a `migrations` directory. */
export function isDataFile(file: string): boolean {
  return file.endsWith(".sql") || file.split("/").includes("migrations");
}

/** Tags inferred from unit files: every matching rule adds its tag; distinct, first-appearance order. */
export function inferUnitTags(files: readonly string[]): readonly CapabilityTag[] {
  const tags = new Set<CapabilityTag>();
  for (const file of files) {
    for (const rule of INFERENCE_RULES) {
      if (rule.matches(file)) tags.add(rule.tag);
    }
  }
  return [...tags];
}

const core = (tags: readonly Scored[]): TagNeed[] => tags.map((tag) => ({ tag, weight: "core" }));
const useful = (tags: readonly Scored[]): TagNeed[] =>
  tags.map((tag) => ({ tag, weight: "useful" }));

/** Keeps the first position of each tag and the highest weight. */
function merge(needs: readonly TagNeed[]): readonly TagNeed[] {
  const byTag = new Map<Scored, TagNeed>();
  for (const need of needs) {
    const previous = byTag.get(need.tag);
    if (!previous || (need.weight === "core" && previous.weight === "useful")) {
      byTag.set(need.tag, need);
    }
  }
  return [...byTag.values()];
}

function shapingNeeds(work: ShapingWork): TagNeed[] {
  return [
    ...core(["investigation", "specification", "verification", "writing"]),
    ...useful(["long-context", ...(work.sourceTags ?? [])]),
  ];
}

function mainNeeds(work: MainWork): TagNeed[] {
  return [
    ...core(["specification", "planning", "writing", "investigation", ...work.areas]),
    ...useful(["long-context", ...(work.ui ? (["ui-design"] as const) : [])]),
  ];
}

function implementerNeeds(work: ImplementerWork): TagNeed[] {
  return core([
    ...work.tags,
    ...inferUnitTags(work.files),
    "testing",
    ...(work.fixRound >= RETRY_FROM_ROUND ? (["debugging"] as const) : []),
  ]);
}

const PERSONA_TAGS: Record<ReviewerPersona, readonly Scored[]> = {
  security: ["security-review"],
  performance: [],
  ui: ["ui-design"],
};

function reviewerNeeds(work: ReviewerWork): TagNeed[] {
  const persona = work.persona === undefined ? [] : PERSONA_TAGS[work.persona];
  return core(["code-review", ...persona]);
}

/** Tag needs of a work item, `core` first, duplicates merged. */
export function workProfile(work: Work): readonly TagNeed[] {
  switch (work.kind) {
    case "shaping":
      return merge(shapingNeeds(work));
    case "main":
      return merge(mainNeeds(work));
    case "scout":
      return merge([...core(["investigation"]), ...useful(["speed"])]);
    case "implementer":
      return merge(implementerNeeds(work));
    case "reviewer":
      return merge(reviewerNeeds(work));
    case "verifier":
      return merge(core(["verification"]));
    default:
      return assertNever(work);
  }
}
