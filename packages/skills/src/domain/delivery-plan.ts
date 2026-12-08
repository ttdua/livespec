import {
  LINK_DIRS,
  type ItemOutcome,
  type ItemReason,
  type LinkResult,
  type SkillLinkSpec,
} from "./values.ts";

export function inlineBlock(name: string, skillMd: string, omittedFiles: number): string {
  const note = omittedFiles > 0 ? `(${omittedFiles} supporting file(s) not included)\n` : "";
  return `<skill name="${name}">\n${skillMd}\n${note}</skill>`;
}

export function planLinks(
  worktreeDir: string,
  skills: readonly { name: string; target: string }[],
): readonly SkillLinkSpec[] {
  return skills.flatMap((s) =>
    LINK_DIRS.map((dir) => ({
      skill: s.name,
      linkPath: `${worktreeDir}/${dir}/${s.name}`,
      target: s.target,
      excludePattern: `/${dir}/${s.name}`,
    })),
  );
}

export function itemOutcome(results: readonly LinkResult[]): {
  outcome: ItemOutcome;
  reason: ItemReason | null;
} {
  if (results.some((r) => r === "created" || r === "in-place")) {
    return { outcome: "delivered", reason: null };
  }
  const failed = results.find((r) => r === "path-exists" || r === "link-failed");
  return { outcome: "not-delivered", reason: failed ?? "link-failed" };
}
