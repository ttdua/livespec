<script lang="ts">
  import { BUILD_MODES, CAPABILITY_TAGS, DIFFICULTIES, isOneOf } from "@livespec/contracts";
  import {
    BUILD_MODE_WORDS,
    DIFFICULTY_WORDS,
    PROPOSER_WORDS,
    type PlanUnitView,
  } from "../domain.ts";
  import type { ClassificationEdits } from "../hooks/use-classification-edits.svelte.ts";

  interface Props {
    unit: PlanUnitView;
    edits: ClassificationEdits;
    /** An answer is on its way. */
    locked: boolean;
  }

  let { unit, edits, locked }: Props = $props();
  const uid = $props.id();
  const edit = $derived(edits.of(unit));
  const proposer = $derived(edit.buildMode === unit.buildMode ? unit.proposedBy : "user");
</script>

<form onsubmit={(event) => event.preventDefault()}>
  <fieldset class="flex flex-col items-start gap-2" disabled={locked}>
    <div class="flex flex-wrap items-end gap-3">
      <label class="flex flex-col gap-1">
        <span class="text-xs text-muted-foreground">Difficulty</span>
        <select
          class="h-8 rounded-lg border border-input bg-background px-2"
          aria-label="Difficulty of {unit.name}"
          value={edit.difficulty}
          onchange={(e) => {
            const difficulty = e.currentTarget.value;
            if (isOneOf(DIFFICULTIES, difficulty)) edits.change(unit, { difficulty });
          }}
        >
          {#each DIFFICULTIES as difficulty (difficulty)}
            <option value={difficulty}>{DIFFICULTY_WORDS[difficulty]}</option>
          {/each}
        </select>
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-xs text-muted-foreground">Build mode</span>
        <select
          class="h-8 rounded-lg border border-input bg-background px-2"
          aria-label="Build mode of {unit.name}"
          aria-describedby="{uid}-by"
          value={edit.buildMode}
          onchange={(e) => {
            const buildMode = e.currentTarget.value;
            if (isOneOf(BUILD_MODES, buildMode)) edits.change(unit, { buildMode });
          }}
        >
          {#each BUILD_MODES as buildMode (buildMode)}
            <option value={buildMode}>{BUILD_MODE_WORDS[buildMode]}</option>
          {/each}
        </select>
      </label>
      <span id="{uid}-by" class="pb-1.5 text-xs text-muted-foreground">
        {PROPOSER_WORDS[proposer]}
      </span>
    </div>
    <fieldset class="flex flex-wrap gap-x-3 gap-y-1">
      <legend class="text-xs text-muted-foreground">Tags of {unit.name}</legend>
      {#each CAPABILITY_TAGS as tag (tag)}
        {const inferred = $derived(unit.inferred.includes(tag))}
        <label class="flex items-center gap-1">
          <input
            type="checkbox"
            checked={edit.tags.includes(tag)}
            disabled={inferred}
            onchange={(e) =>
              edits.change(unit, {
                tags: e.currentTarget.checked
                  ? [...edit.tags, tag]
                  : edit.tags.filter((other) => other !== tag),
              })}
          />
          <span>{tag}</span>
          {#if inferred}
            <span class="text-xs text-muted-foreground">Follows from the files</span>
          {/if}
        </label>
      {/each}
    </fieldset>
  </fieldset>
</form>
