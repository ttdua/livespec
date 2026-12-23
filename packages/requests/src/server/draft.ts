import type { Request } from "../domain/request.ts";
import type { RequestsServiceDeps } from "./deps.ts";

/** Clears the draft of the request's answer dialog; a failure is logged, never thrown. */
export async function clearDraft(deps: RequestsServiceDeps, request: Request): Promise<void> {
  try {
    await deps.drafts.clear(`request:${request.id}`);
  } catch {
    deps.logger.warn("request draft not cleared", {
      requestId: request.id,
      projectId: request.projectId,
      code: "clear-failed",
    });
  }
}
