import type { SessionId, SessionUpdate } from "@livespec/contracts";
import { appendActivity } from "../domain/activity.ts";
import { redactPath, redactSecrets, secretForms } from "../domain/redact.ts";
import { pathInAny, toolDetail, toolSummary, type ToolContent } from "../domain/tool-detail.ts";
import type { ActivityRow } from "../domain/values.ts";
import type { SessionRecord } from "../store/index.ts";
import type { PoolCore } from "./context.ts";

type Target = Pick<SessionRecord, "id" | "projectId" | "cwd">;

/** Paths become relative first: a secret holding the working directory would break that. */
function redactContent(
  c: ToolContent,
  cwds: readonly string[],
  secrets: readonly string[],
): ToolContent {
  const redact = (text: string): string => redactSecrets(text, secrets);
  return {
    ...(c.diffs === undefined
      ? {}
      : {
          diffs: c.diffs.map((d) => ({
            path: redactPath(pathInAny(cwds, d.path), cwds, secrets),
            ...(d.oldText === undefined ? {} : { oldText: redact(d.oldText) }),
            newText: redact(d.newText),
          })),
        }),
    ...(c.output === undefined ? {} : { output: redact(c.output) }),
  };
}

/**
 * The only way a row is stored: secrets are removed from the whole text and content before the
 * detail cuts anything. The app's secrets are read per row: a forge token is known once used.
 */
async function store(
  core: PoolCore,
  s: Target,
  row: ActivityRow,
  content: ToolContent = {},
): Promise<void> {
  const live = core.live.get(s.id);
  const [cwd, resolved = cwd] = live?.cwd ?? [s.cwd];
  const cwds = [cwd, resolved];
  const secrets = secretForms([...(live?.secrets ?? []), ...core.deps.knownSecrets()], cwds);
  const clean = redactContent(content, cwds, secrets);
  const summary = toolSummary(clean, cwd);
  const version = await core.deps.repo.appendActivity(
    s.id,
    {
      ...row,
      text: redactSecrets(row.text, secrets),
      ...(summary === undefined ? {} : { summary }),
    },
    toolDetail(clean, cwd),
  );
  if (live !== undefined) {
    live.openMessage = row.kind === "message" ? { turn: live.turn, text: row.text } : undefined;
  }
  core.activity.notify(s, version);
}

/** Appends the rows an update shows. Call only under the session's serial chain. */
export async function appendUpdate(core: PoolCore, s: Target, u: SessionUpdate): Promise<void> {
  const live = core.live.get(s.id);
  const open = live?.openMessage;
  const last = await core.deps.repo.lastActivity(s.id);
  // A chunk joins the raw text: a stored, redacted one would hide the start of a split secret.
  const raw = last?.kind === "message" && open !== undefined ? { ...last, text: open.text } : last;
  const change = appendActivity(raw, u, live?.turn ?? 0, {
    at: core.deps.clock.now(),
    ...(open === undefined ? {} : { lastTurn: open.turn }),
  });
  const row = change.replace ?? change.add;
  if (row === undefined) return;
  await store(core, s, row, u.kind === "tool-call" ? u : {});
}

/** Appends an `effort` row. Call only under the session's serial chain. */
export async function appendEffort(
  core: PoolCore,
  s: Target,
  change: { from: string; to: string },
): Promise<void> {
  const last = await core.deps.repo.lastActivity(s.id);
  await store(core, s, {
    seq: (last?.seq ?? 0) + 1,
    kind: "effort",
    text: `effort ${change.from} → ${change.to}`,
    at: core.deps.clock.now(),
  });
}

/** Runs `write` on the session's serial chain. */
export function onChain(core: PoolCore, id: SessionId, write: () => Promise<void>): Promise<void> {
  return core.serial.run(id, write);
}
