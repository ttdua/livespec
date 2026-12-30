import type { SessionRole } from "@livespec/contracts";
import { allowedSurveyTools, type SessionBinding } from "@livespec/mcp";
import type { ScoutsService } from "@livespec/scouts";

/**
 * The allowed actions of the binding's role: a scout gets those of its survey, `subjectRole` those
 * of `subjectTools`, and every other role none, as it has no tool with a state check here.
 */
export async function roleActions(
  scouts: Pick<ScoutsService, "byTask">,
  { role, taskId }: SessionBinding,
  subjectRole: SessionRole,
  subjectTools: () => readonly string[],
): Promise<readonly string[]> {
  if (role === "scout") return allowedSurveyTools((await scouts.byTask(taskId))?.state.kind);
  return role === subjectRole ? subjectTools() : [];
}
