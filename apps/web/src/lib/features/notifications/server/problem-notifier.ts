import type { Logger } from "@livespec/contracts";
import { notificationLink } from "../domain/link.ts";
import type { DesktopNotifier } from "./ports.ts";
import type { SystemProblemEvent } from "./system-problems.ts";

export type ProblemNotifierDeps = Readonly<{
  notifier: DesktopNotifier;
  origin: { get(): string | undefined };
  logger: Logger;
}>;

/** Notifies a raised problem once per `<projectId>/<key>` until it is cleared. */
export function problemNotifier(deps: ProblemNotifierDeps): (e: SystemProblemEvent) => void {
  const raised = new Set<string>();
  return (e) => {
    const key = `${e.projectId}/${e.key}`;
    if (e.type === "cleared") {
      raised.delete(key);
      return;
    }
    if (raised.has(key)) return;
    raised.add(key);
    const origin = deps.origin.get();
    if (origin === undefined) {
      deps.logger.debug("desktop notification skipped: no origin yet", {
        kind: "system-problem",
        id: key,
      });
      return;
    }
    deps.notifier.notify({
      title: e.title,
      body: e.detail,
      url: notificationLink(origin, e.projectId, e.target),
      kind: "system-problem",
      id: key,
    });
  };
}
