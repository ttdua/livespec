<script lang="ts">
  import type { DependencyOption } from "../domain/change-cards.ts";
  import type { Dependency } from "../domain/proposal-edits.ts";

  interface Props {
    options: readonly DependencyOption[];
    /** An answer is on its way. */
    locked: boolean;
    /** Why these dependencies stop an approval. */
    issue: string | undefined;
    onchange: (dependency: Dependency, on: boolean) => void;
  }

  let { options, locked, issue, onchange }: Props = $props();
  const uid = $props.id();
</script>

{#if options.length > 0}
  <fieldset aria-describedby="{uid}-issue" disabled={locked} class="flex flex-col gap-1">
    <legend class="text-xs text-muted-foreground">Depends on</legend>
    {#each options as option (option.key)}
      <label class="flex items-center gap-2">
        <input
          type="checkbox"
          checked={option.checked}
          onchange={(e) => onchange(option.dependency, e.currentTarget.checked)}
        />
        <span class="break-all">{option.label}</span>
      </label>
    {/each}
  </fieldset>
{/if}
<p id="{uid}-issue" class="text-xs text-destructive empty:hidden">{issue}</p>
