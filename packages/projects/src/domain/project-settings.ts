import { err, ok, type DomainError, type EventOf, type Result } from "@livespec/contracts";
import { decideChange, type DecideContext, type SettingsChange } from "./decide.ts";
import type { Project, ProjectSettings, ProjectSettingsPatch } from "./values.ts";

export function changeProjectSettings(
  project: Project,
  expectedVersion: number,
  patch: ProjectSettingsPatch,
  ctx: DecideContext,
): Result<
  { change: SettingsChange<ProjectSettings>; event?: EventOf<"project.settings-changed"> },
  DomainError<"settings-conflict">
> {
  const merged: ProjectSettings = { ...project.settings.value, ...patch };
  const decided = decideChange(project.settings, expectedVersion, merged, ctx.now);
  if (!decided.ok) return err(decided.error);
  const change = decided.value;
  if (change.kind === "unchanged") return ok({ change });
  const { version } = change.next;
  return ok({
    change,
    event: {
      id: ctx.eventId,
      type: "project.settings-changed",
      occurredAt: ctx.now,
      projectId: project.id,
      payload: { version, changed: change.history.changed },
    },
  });
}
