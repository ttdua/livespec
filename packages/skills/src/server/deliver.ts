import { ok, type Async } from "@livespec/contracts";
import { inlineBlock, itemOutcome, planLinks } from "../domain/delivery-plan.ts";
import type { DeliveryWarning, LinkResult, SkillLinkSpec, SnapshotFile } from "../domain/values.ts";
import type { SkillLibraryDeps } from "./deps.ts";
import type { ItemResult } from "./record.ts";

/** What one delivery method yields; fields the method does not use are empty. */
export type Delivered = Readonly<{
  results: readonly ItemResult[];
  warnings: readonly DeliveryWarning[];
  skillPaths: readonly string[];
  links: readonly SkillLinkSpec[];
  inlineText: string;
}>;

export type PathedSkill = Readonly<{ name: string; path: string }>;
export type FilesSkill = Readonly<{ name: string; files: readonly SnapshotFile[] }>;

const NONE = { warnings: [], skillPaths: [], links: [], inlineText: "" } as const;

export function deliverFlag(skills: readonly PathedSkill[]): Delivered {
  return {
    ...NONE,
    results: skills.map((s) => ({
      name: s.name,
      path: s.path,
      outcome: "delivered",
      reason: null,
    })),
    skillPaths: skills.map((s) => s.path),
  };
}

export function deliverInline(skills: readonly FilesSkill[]): Delivered {
  const decoder = new TextDecoder();
  const blocks = skills.map((s) => {
    const md = s.files.find((f) => f.path === "SKILL.md");
    return inlineBlock(
      s.name,
      md === undefined ? "" : decoder.decode(md.bytes),
      s.files.length - 1,
    );
  });
  return {
    ...NONE,
    results: skills.map((s) => ({ name: s.name, path: null, outcome: "delivered", reason: null })),
    inlineText: blocks.join("\n\n"),
  };
}

const relative = (worktreeDir: string, link: SkillLinkSpec) =>
  link.linkPath.slice(worktreeDir.length + 1);

/**
 * Inspects every link, excludes the free and ours paths, and only then writes links.
 * An exclude failure writes nothing.
 */
export async function deliverProjectDir(
  deps: SkillLibraryDeps,
  worktreeDir: string,
  skills: readonly PathedSkill[],
): Async<Delivered, "exclude-failed"> {
  const specs = planLinks(
    worktreeDir,
    skills.map((s) => ({ name: s.name, target: s.path })),
  );
  const states = await Promise.all(specs.map((spec) => deps.links.inspect(spec)));
  const writable = specs.filter(
    (_, i) => states[i] === "free" || states[i] === "ours" || states[i] === "stale",
  );
  if (writable.length > 0) {
    const excluded = await deps.excludes.add(
      worktreeDir,
      writable.map((l) => l.excludePattern),
    );
    if (!excluded.ok) {
      return {
        ok: false,
        error: { code: "exclude-failed", message: excluded.error.message },
      };
    }
  }
  const outcomes = new Map<SkillLinkSpec, LinkResult>();
  for (const [i, spec] of specs.entries()) {
    const state = states[i];
    if (state === "occupied") outcomes.set(spec, "path-exists");
    else if (state === "blocked") outcomes.set(spec, "link-failed");
    else outcomes.set(spec, await deps.links.link(spec));
  }
  return ok(summarise(worktreeDir, skills, specs, outcomes));
}

function summarise(
  worktreeDir: string,
  skills: readonly PathedSkill[],
  specs: readonly SkillLinkSpec[],
  outcomes: ReadonlyMap<SkillLinkSpec, LinkResult>,
): Delivered {
  const warnings: DeliveryWarning[] = [];
  const links: SkillLinkSpec[] = [];
  const results = skills.map((s): ItemResult => {
    const own = specs.filter((l) => l.skill === s.name);
    const linkResults = own.map((l) => outcomes.get(l) ?? "link-failed");
    for (const [i, link] of own.entries()) {
      const r = linkResults[i];
      if (r === "created" || r === "in-place") links.push(link);
      else
        warnings.push({
          code: r ?? "link-failed",
          skill: s.name,
          path: relative(worktreeDir, link),
        });
    }
    const { outcome, reason } = itemOutcome(linkResults);
    return { name: s.name, path: outcome === "delivered" ? s.path : null, outcome, reason };
  });
  return { results, warnings, skillPaths: [], links, inlineText: "" };
}
