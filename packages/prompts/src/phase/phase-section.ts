import { renderDataBlock } from "../data-block.ts";
import {
  isAbsolutePath,
  isPackRepo,
  isPhaseKind,
  isSessionRole,
  type IssueCollector,
} from "../issues.ts";
import { LABELS, type LabelKey } from "../labels.ts";

export type PhaseSkill = Readonly<{ name: string; path: string; required: boolean }>;

export type PhaseContext = Readonly<{
  phase: Readonly<{
    id: string;
    kind: string;
    gate: string;
    checks: readonly string[];
    fragments: Readonly<Record<string, string>>;
  }>;
  iteration: number;
  packRepo: string;
  role: string;
  skills: readonly PhaseSkill[];
  returnedFrom?: Readonly<{ phaseId: string; reason: string }>;
}>;

export const label = (key: LabelKey): string => LABELS[key];

/** Collects every problem of a phase context; `prefix` is "" or e.g. "phase.". */
export function checkPhaseContext(c: IssueCollector, prefix: string, ctx: PhaseContext): void {
  const minIteration = ctx.returnedFrom === undefined ? 1 : 2;
  c.check(isPhaseKind(ctx.phase.kind), `${prefix}phase.kind`, "kind must be a phase kind");
  c.check(
    Number.isInteger(ctx.iteration) && ctx.iteration >= minIteration,
    `${prefix}iteration`,
    `iteration must be an integer of at least ${minIteration}`,
  );
  c.check(isPackRepo(ctx.packRepo), `${prefix}packRepo`, "packRepo must be <owner>/<repo>");
  c.check(isSessionRole(ctx.role), `${prefix}role`, "role must be a session role");
  ctx.skills.forEach((s, i) => {
    c.check(s.name !== "", `${prefix}skills.${i}.name`, "skill name must not be empty");
    c.check(isAbsolutePath(s.path), `${prefix}skills.${i}.path`, "skill path must be absolute");
  });
  if (ctx.returnedFrom !== undefined) {
    c.check(
      ctx.returnedFrom.phaseId !== "",
      `${prefix}returnedFrom.phaseId`,
      "returned-from phase must not be empty",
    );
    c.check(
      ctx.returnedFrom.reason !== "",
      `${prefix}returnedFrom.reason`,
      "return reason must not be empty",
    );
  }
}

export function renderFacts(ctx: PhaseContext): string {
  const checks = ctx.phase.checks.length === 0 ? label("none") : ctx.phase.checks.join(", ");
  return [
    label("facts"),
    `Phase: ${ctx.phase.id} (kind: ${ctx.phase.kind})`,
    `Iteration: ${ctx.iteration}`,
    `Gate: ${ctx.phase.gate}`,
    `Checks: ${checks}`,
  ].join("\n");
}

/** The return section, or `undefined` for a first entry. */
export function renderReturned(ctx: PhaseContext): string | undefined {
  if (ctx.returnedFrom === undefined) return undefined;
  return [
    label("returned"),
    `Returned from: ${ctx.returnedFrom.phaseId}`,
    renderDataBlock({ source: "return-reason", content: ctx.returnedFrom.reason }),
    label("earlierGates"),
  ].join("\n");
}

/** The pack note for the context's role, or `undefined` when the phase has none. */
export function renderPackNotes(ctx: PhaseContext): string | undefined {
  const note = ctx.phase.fragments[ctx.role];
  return note === undefined ? undefined : `${label("packNotes")}\n${note}`;
}

function skillGroup(ctx: PhaseContext, heading: string, required: boolean): string {
  const items = ctx.skills
    .filter((s) => s.required === required)
    .map((s) => `- ${ctx.packRepo}:${s.name} — ${s.path}`);
  return items.length === 0 ? `${heading} ${label("none")}` : [heading, ...items].join("\n");
}

export function renderSkills(ctx: PhaseContext): string {
  return [
    `${label("skills")} (pack: ${ctx.packRepo})`,
    skillGroup(ctx, label("required"), true),
    skillGroup(ctx, label("optional"), false),
  ].join("\n");
}

/** Facts, return, pack notes and skills: the part a phase entry and a packet share. */
export function renderPhaseSections(ctx: PhaseContext): readonly string[] {
  return [renderFacts(ctx), renderReturned(ctx), renderPackNotes(ctx), renderSkills(ctx)].filter(
    (s) => s !== undefined,
  );
}
