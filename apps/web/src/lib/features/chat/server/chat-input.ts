import { parseId, type DomainError, type Result, domainError, err, ok } from "@livespec/contracts";
import type { RedirectTarget } from "@livespec/orchestrator";

export type ThreadField = { kind: "change" | "shaping"; id: string };

/** The thread of the send form (`change:<id>` or `shaping:<id>`, checked by the schema). */
export function threadOf(field: string | undefined): ThreadField | undefined {
  if (field === undefined || field === "") return undefined;
  const [kind, id] = field.split(":");
  return { kind: kind === "shaping" ? "shaping" : "change", id: id ?? "" };
}

type RawTarget = { decision: string; changeId?: string; shapingId?: string; title?: string };

/** The orchestrator target of a validated redirect; an id that is not one is a missing target. */
export function redirectTargetOf(
  raw: RawTarget,
): Result<RedirectTarget, DomainError<"change-not-found" | "shaping-not-found">> {
  if (raw.decision === "reply") return ok({ decision: "reply" });
  if (raw.decision === "attach") {
    const changeId = parseId("change", raw.changeId ?? "");
    return changeId.ok
      ? ok({ decision: "attach", changeId: changeId.value })
      : err(domainError("change-not-found", "Change not found"));
  }
  if (raw.shapingId !== undefined) {
    const shapingId = parseId("shaping", raw.shapingId);
    return shapingId.ok
      ? ok({ decision: "shape", shapingId: shapingId.value })
      : err(domainError("shaping-not-found", "Shaping not found"));
  }
  return ok({ decision: "shape", title: raw.title ?? "" });
}
