import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import {
  allowedShapingTools,
  type SessionBinding,
  type ShapingStatusDetail,
  type StatusReader,
  type SubjectStatus,
} from "@livespec/mcp";
import { formatReference } from "@livespec/references";
import type { RequestsService } from "@livespec/requests";
import type { ScoutsService, Survey } from "@livespec/scouts";
import type { ShapingsService } from "@livespec/shapings";
import { shapingViewOf } from "../shaping-agent-adapters.ts";
import { RequestsToken, ScoutsToken, ShapingsToken } from "../tokens.ts";
import { openRequestsOf } from "./open-requests.ts";
import { roleActions } from "./role-actions.ts";

/** The reads behind the status of a Shaping. */
export type ShapingStatusSources = {
  readonly shapings: Pick<ShapingsService, "get">;
  readonly requests: Pick<RequestsService, "listByItem" | "get">;
  readonly scouts: Pick<ScoutsService, "byTask" | "listBySubject">;
};

const surveyStatus = ({
  id,
  version,
  task,
  state,
}: Survey): ShapingStatusDetail["surveys"][number] => ({
  reference: formatReference({ kind: "session", id, version }),
  task,
  state: state.kind,
});

/**
 * The status of the Shaping of `binding`, with the allowed actions of the caller's role. Phase is
 * empty and there are no units. Fails with `not-found` for an unknown Shaping.
 */
export async function readShapingStatus(
  { shapings, requests, scouts }: ShapingStatusSources,
  binding: SessionBinding,
): Promise<Result<SubjectStatus, DomainError<string>>> {
  const missing = err(domainError("not-found", "the shaping was not found"));
  if (binding.subject.kind !== "shaping") return missing;
  const { id } = binding.subject;
  const found = await shapings.get(id);
  if (!found.ok) return missing;
  const shaping = found.value;
  const view = shapingViewOf(shaping);
  const surveys = await scouts.listBySubject({ kind: "shaping", shapingId: id });
  return ok({
    subject: { kind: "shaping", id, title: shaping.title },
    phase: "",
    status: shaping.status,
    openRequests: await openRequestsOf(requests, shaping.projectId, {
      kind: "shaping",
      shapingId: id,
    }),
    units: [],
    allowedActions: await roleActions(scouts, binding, "shaping", () => allowedShapingTools(view)),
    shaping: {
      ...view,
      findings: shaping.findings.map(({ claim, status }) => ({ claim, status })),
      surveys: surveys.map(surveyStatus),
    },
  });
}

/** `readShapingStatus` over the app's services, resolved at each call. */
export function shapingStatusOf(r: Resolver): StatusReader {
  return {
    read: (binding) =>
      readShapingStatus(
        {
          shapings: r.resolve(ShapingsToken),
          requests: r.resolve(RequestsToken),
          scouts: r.resolve(ScoutsToken),
        },
        binding,
      ),
  };
}
