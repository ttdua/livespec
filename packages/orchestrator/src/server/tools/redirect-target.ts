import { domainError, err, idOf, ok, type DomainError, type Result } from "@livespec/contracts";
import type { RedirectTarget } from "../../domain/clarification.ts";
import { parseTarget } from "../../domain/target.ts";
import { isShapingTitle } from "./open-shaping.ts";

/** A target as a tool call names it: `target` is a reference text, `title` names a new Shaping. */
export type NamedTarget = Readonly<{
  decision: "reply" | "attach" | "shape";
  target?: string | undefined;
  title?: string | undefined;
}>;

type TargetCode = "change-not-found" | "shaping-not-found" | "invalid-routing";

/**
 * The target `named` stands for, without checking that it exists. `target` wins over `title`, and
 * `reply` takes neither.
 */
export function redirectTargetOf({
  decision,
  target,
  title,
}: NamedTarget): Result<RedirectTarget, DomainError<TargetCode>> {
  if (decision === "reply") return ok({ decision });
  const parsed = target === undefined ? undefined : parseTarget(target);
  if (decision === "attach") {
    return parsed?.kind === "change"
      ? ok({ decision, changeId: idOf("change", parsed.id) })
      : err(domainError("change-not-found", "attach needs a change target", { target }));
  }
  if (target !== undefined) {
    return parsed?.kind === "shaping"
      ? ok({ decision, shapingId: idOf("shaping", parsed.id) })
      : err(domainError("shaping-not-found", "shape target must be a Shaping", { target }));
  }
  return title !== undefined && isShapingTitle(title)
    ? ok({ decision, title })
    : err(domainError("invalid-routing", "shape without a target needs a title"));
}
