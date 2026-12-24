import { ok, type Async, type DomainError, type SessionConfinement } from "@livespec/contracts";
import { isSandboxRefusal } from "../sandbox/refusal.ts";
import { READ_ONLY_ROLES } from "../domain/roles.ts";
import type { SessionRecord } from "../store/index.ts";
import { appendUpdate } from "./activity-log.ts";
import type { PoolCore } from "./context.ts";

/** Where a session's agent works; read-only sessions also carry what locks them in. */
export type SessionPlace = {
  readonly cwd: string;
  readonly confinement?: SessionConfinement;
  readonly warnings?: readonly string[];
};

export const isReadOnly = (rec: Pick<SessionRecord, "role">): boolean =>
  READ_ONLY_ROLES.includes(rec.role);

/** The place of a new agent session; makes the scratch folder of a read-only one. */
export async function preparePlace(
  core: PoolCore,
  rec: SessionRecord,
): Async<SessionPlace, "scratch-failed"> {
  return isReadOnly(rec) ? core.deps.scratch.prepare(rec) : ok({ cwd: rec.cwd });
}

/** The place a resumed agent session was launched in. */
export async function reopenPlace(
  core: PoolCore,
  rec: SessionRecord,
): Async<SessionPlace, "scratch-failed"> {
  return isReadOnly(rec) ? core.deps.scratch.reopen(rec) : ok({ cwd: rec.cwd });
}

/** Starts removing the scratch folder of a read-only session; the pool's disposal waits for it. */
export function discardPlace(core: PoolCore, rec: Pick<SessionRecord, "id" | "role">): void {
  if (isReadOnly(rec)) core.removals.track(core.deps.scratch.remove(rec.id));
}

/** Appends one warning row per warning of the place. Call only under the session's serial chain. */
export async function appendPlaceWarnings(
  core: PoolCore,
  rec: SessionRecord,
  { warnings = [] }: SessionPlace,
): Promise<void> {
  for (const message of warnings) await appendUpdate(core, rec, { kind: "warning", message });
}

/** Appends a warning row. Call only under the session's serial chain. */
export const warnNoSandbox = (core: PoolCore, rec: SessionRecord, reason: string): Promise<void> =>
  appendUpdate(core, rec, {
    kind: "warning",
    message: `read-only roles cannot run here: ${reason}`,
  });

/** Appends the reason of a failed agent start when the sandbox refused it, else nothing. */
export async function warnRefusedStart(
  core: PoolCore,
  rec: SessionRecord,
  error: DomainError<string>,
): Promise<void> {
  if (isSandboxRefusal(error)) await warnNoSandbox(core, rec, error.message);
}

/** Appends a warning row. Call only under the session's serial chain. */
export const warnFolderNotReady = (
  core: PoolCore,
  rec: SessionRecord,
  message: string,
): Promise<void> =>
  appendUpdate(core, rec, { kind: "warning", message: `session folder not ready: ${message}` });

/**
 * Why the sandbox cannot lock this place, which then gets a warning row holding the reason;
 * `undefined` when it can.
 * Call only under the session's serial chain.
 */
export async function objectionTo(
  core: PoolCore,
  rec: SessionRecord,
  { confinement }: SessionPlace,
): Promise<string | undefined> {
  const reason = confinement === undefined ? undefined : core.deps.sandbox.objection(confinement);
  if (reason !== undefined) await warnNoSandbox(core, rec, reason);
  return reason;
}
