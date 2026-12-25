<script lang="ts">
  import type { Scored } from "@livespec/contracts";
  import { ALL_SCORES_BECOME_YOURS } from "../domain/copy.ts";
  import type { FormFieldIssue } from "../domain/issues.ts";
  import { SCORED_TAGS, type ModelValues } from "../domain/worker-pool.ts";
  import { useLatchedOpen } from "../hooks/use-latched-open.svelte.ts";
  import type { ModelSaveHandle } from "../hooks/use-model-form.svelte.ts";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    scores: ModelSaveHandle["fields"]["scores"];
    values: ModelValues["scores"];
    /** The issues below `scores`. */
    issues: readonly FormFieldIssue[];
  }

  let { scores, values, issues }: Props = $props();
  const of = (index: number): readonly FormFieldIssue[] =>
    issues.filter((issue) => issue.path[1] === index);
  const value = (tag: Scored): number | undefined => values[tag];
  const shown = useLatchedOpen(() => issues);
</script>

<details bind:open={shown.open}>
  <summary class="cursor-pointer text-sm underline">Scores</summary>
  <p class="text-muted-foreground py-1 text-xs">{ALL_SCORES_BECOME_YOURS}</p>
  <div class="grid grid-cols-2 gap-2">
    {#each SCORED_TAGS as tag, index (tag)}
      {const field = $derived(scores[index])}
      {#if field !== undefined}
        <input {...field.tag.as("hidden", tag)} />
        <SettingsField label={tag} issues={of(index)}>
          {#snippet control(aria)}
            <input
              {...field.value.as("number", value(tag))}
              {...aria}
              step="any"
              class="border-input bg-background h-8 rounded-lg border px-2 text-sm"
            />
          {/snippet}
        </SettingsField>
      {/if}
    {/each}
  </div>
</details>
