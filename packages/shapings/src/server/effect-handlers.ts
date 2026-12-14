import type { EffectHandler, EffectToRun } from "@livespec/store";
import {
  LIVESPEC_LABEL_COLOR,
  commentMarker,
  isChangeIssuePayload,
  isIssueCommentPayload,
  isIssueLabelPayload,
  type ShapingEffectKind,
} from "../domain/effects.ts";
import type { ShapingForge } from "./ports.ts";

/** Throws when the forge fails, so the outbox retries; delivery is at least once. */
async function forgeOf(forge: ShapingForge, projectId: Parameters<ShapingForge["forProject"]>[0]) {
  const found = await forge.forProject(projectId);
  if (!found.ok) throw new Error(`forge unavailable: ${found.error.code}`);
  return found.value;
}

function must<T>(r: { ok: true; value: T } | { ok: false; error: { code: string } }, what: string) {
  if (!r.ok) throw new Error(`${what} failed: ${r.error.code}`);
  return r.value;
}

const malformed = (effect: EffectToRun): Error => new Error(`malformed payload for ${effect.kind}`);

export function shapingEffectHandlers(
  forge: ShapingForge,
): Readonly<Record<ShapingEffectKind, EffectHandler>> {
  return {
    "shaping.issue-label": async (effect) => {
      const p = effect.payload;
      if (!isIssueLabelPayload(p)) throw malformed(effect);
      const target = await forgeOf(forge, p.projectId);
      must(
        await target.forge.ensureLabel(target.repo, { name: p.label, color: LIVESPEC_LABEL_COLOR }),
        "ensureLabel",
      );
      must(await target.forge.addLabels(target.repo, p.issue, [p.label]), "addLabels");
    },
    "shaping.issue-comment": async (effect) => {
      const p = effect.payload;
      if (!isIssueCommentPayload(p)) throw malformed(effect);
      const target = await forgeOf(forge, p.projectId);
      const issue = must(await target.forge.getIssue(target.repo, p.issue), "getIssue");
      const marker = commentMarker(effect.idempotencyKey);
      if (issue.comments.some((c) => c.body.includes(marker))) return;
      must(await target.forge.comment(target.repo, p.issue, p.body), "comment");
    },
    "shaping.change-issue": async (effect) => {
      const p = effect.payload;
      if (!isChangeIssuePayload(p)) throw malformed(effect);
      const target = await forgeOf(forge, p.projectId);
      const open = must(await target.forge.listOpenIssues(target.repo), "listOpenIssues");
      if (open.some((i) => i.labels.includes(p.label))) return;
      must(
        await target.forge.ensureLabel(target.repo, { name: p.label, color: LIVESPEC_LABEL_COLOR }),
        "ensureLabel",
      );
      must(
        await target.forge.createIssue(target.repo, {
          title: p.title,
          body: p.body,
          labels: [p.label],
        }),
        "createIssue",
      );
    },
  };
}
