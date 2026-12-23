import { ISSUE_LINK_EFFECT, isIssueLinkPayload, type IssueLinkPayload } from "@livespec/inputs";
import { LIVESPEC_LABEL_COLOR, LIVESPEC_LABEL_PREFIX } from "@livespec/shapings";
import type { EffectHandler } from "@livespec/store";
import type { OrchestratorDeps } from "./deps.ts";
import type { IssueLabel } from "./ports.ts";

type IssueLabelDeps = Pick<OrchestratorDeps, "changes" | "forge" | "changeIssues" | "labels">;

type ForgeResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: { readonly code: string } };

const failed = (operation: string, code: string) => new Error(`${operation} failed: ${code}`);

/** Throws with the forge's code only, so no issue text reaches the effect's error or a log. */
function must<T>(result: ForgeResult<T>, operation: string): T {
  if (!result.ok) throw failed(operation, result.error.code);
  return result.value;
}

/**
 * Adds our label. The row is stored before the label is written, so a stop between the two leaves a
 * row the retry repairs, and never a label of ours that looks like the user's.
 */
async function addLabel(deps: IssueLabelDeps, key: IssueLabel, ours: boolean): Promise<void> {
  const { forge, repo } = must(await deps.forge.forProject(key.projectId), "forProject");
  if (!ours) {
    const issue = must(await forge.getIssue(repo, key.issue), "getIssue");
    // Set by someone else: it is not ours to remove later.
    if (issue.labels.includes(key.label)) return;
    await deps.labels.add(key);
  }
  must(
    await forge.ensureLabel(repo, { name: key.label, color: LIVESPEC_LABEL_COLOR }),
    "ensureLabel",
  );
  must(await forge.addLabels(repo, key.issue, [key.label]), "addLabels");
}

async function removeLabel(deps: IssueLabelDeps, key: IssueLabel): Promise<void> {
  const { forge, repo } = must(await deps.forge.forProject(key.projectId), "forProject");
  const removed = await forge.removeLabel(repo, key.issue, key.label);
  if (!removed.ok && removed.error.code !== "not-found") {
    throw failed("removeLabel", removed.error.code);
  }
  await deps.labels.remove(key);
}

/** Makes the label of one issue match the current links, whatever enqueued the effect. */
async function reconcile(deps: IssueLabelDeps, link: IssueLinkPayload): Promise<void> {
  const { projectId, changeId, issue } = link;
  const change = await deps.changes.get(changeId);
  if (change === undefined || change.projectId !== projectId) return;
  if (change.state.stage === "closed") return;
  const key = { projectId, issue, label: `${LIVESPEC_LABEL_PREFIX}${change.name}` };
  const [issues, ours] = await Promise.all([deps.changeIssues(projectId), deps.labels.has(key)]);
  if (issues.get(changeId)?.includes(issue) === true) await addLabel(deps, key, ours);
  else if (ours) await removeLabel(deps, key);
}

/** The outbox handlers of the orchestrator. */
export function orchestratorEffectHandlers(
  deps: IssueLabelDeps,
): Readonly<Record<typeof ISSUE_LINK_EFFECT, EffectHandler>> {
  return {
    [ISSUE_LINK_EFFECT]: async (effect) => {
      if (!isIssueLinkPayload(effect.payload)) {
        throw new Error(`malformed payload for ${effect.kind}`);
      }
      await reconcile(deps, effect.payload);
    },
  };
}
