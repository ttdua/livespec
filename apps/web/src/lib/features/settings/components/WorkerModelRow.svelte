<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { effortsText, sourcedText, usageText } from "../domain/format.ts";
  import { SCORED_TAGS } from "../domain/worker-pool.ts";
  import type { ModelView } from "../settings.types.ts";

  interface Props {
    model: ModelView;
    onedit: (trigger: HTMLElement) => void;
  }

  let { model, onedit }: Props = $props();
  const name = $derived(`${model.agentId}/${model.modelId}`);
</script>

<li class="flex flex-col gap-1 rounded-lg border p-3 text-sm" aria-label={name}>
  <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
    <strong>{model.modelId}</strong>
    <span>{model.enabled ? "Enabled" : "Disabled"}</span>
    <span>Tier: {sourcedText(model.tier, model.tierSource)}</span>
    <span>Limit: {sourcedText(model.sessionLimit, null)}</span>
    <span>Efforts: {effortsText(model.efforts)}</span>
    <span>Breaks cache: {sourcedText(model.breaksCache, model.breaksCacheSource)}</span>
  </div>
  <p role="status" class="text-xs">{usageText(model)}</p>
  <details class="text-xs">
    <summary class="cursor-pointer underline">Scores</summary>
    <dl class="grid grid-cols-[max-content_max-content] gap-x-4 pt-1">
      {#each SCORED_TAGS as tag (tag)}
        <dt>{tag}</dt>
        <dd>{sourcedText(model.scores[tag], model.scoresSource)}</dd>
      {/each}
    </dl>
  </details>
  <div>
    <Button type="button" size="xs" variant="outline" onclick={(e) => onedit(e.currentTarget)}>
      Edit<span class="sr-only"> {name}</span>
    </Button>
  </div>
</li>
