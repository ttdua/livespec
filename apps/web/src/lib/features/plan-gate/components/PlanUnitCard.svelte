<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import {
    BUILD_MODE_WORDS,
    DIFFICULTY_WORDS,
    PROPOSER_WORDS,
    runWords,
    type PlanUnitView,
  } from "../domain.ts";
  import type { ClassificationEdits } from "../hooks/use-classification-edits.svelte.ts";
  import ClassificationEditor from "./ClassificationEditor.svelte";

  interface Props {
    unit: PlanUnitView;
    /** Set while the unit can be edited. */
    edits: ClassificationEdits | undefined;
    /** An answer is on its way. */
    locked: boolean;
  }

  let { unit, edits, locked }: Props = $props();
  const uid = $props.id();
  const run = $derived(runWords(unit.run));
</script>

<section aria-labelledby={uid} class="flex flex-col gap-2 rounded-lg border p-3">
  <h4 id={uid} class="font-medium break-all">{unit.name}</h4>
  <p class="text-xs break-words text-muted-foreground">
    {unit.covers === 1 ? "Covers 1 scenario" : `Covers ${unit.covers} scenarios`}
    {#if unit.after.length > 0}
      · after {unit.after.join(", ")}
    {/if}
  </p>
  <p class={["flex gap-2 break-words", run.problem && "text-destructive"]}>
    {#if run.problem}
      <CircleAlertIcon class="mt-0.5 size-4 shrink-0" role="img" aria-label="Problem" />
    {/if}
    <span>{run.text}</span>
  </p>
  {#if edits === undefined}
    <p>Difficulty: {DIFFICULTY_WORDS[unit.difficulty]}</p>
    <p>Tags: {unit.tags.join(", ") || "none"}</p>
    <p>Build mode: {BUILD_MODE_WORDS[unit.buildMode]} {PROPOSER_WORDS[unit.proposedBy]}</p>
  {:else}
    <ClassificationEditor {unit} {edits} {locked} />
  {/if}
  <details>
    <summary class="cursor-pointer">Details of {unit.name}</summary>
    <div class="mt-2 flex flex-col gap-2">
      <div>
        <h5 class="text-xs text-muted-foreground">Files</h5>
        <ul>
          {#each unit.files as file, i (i)}
            <li class="break-all">{file}</li>
          {/each}
        </ul>
      </div>
      <div>
        <h5 class="text-xs text-muted-foreground">Verify</h5>
        <code class="break-all">{unit.verify}</code>
      </div>
      <div>
        <h5 class="text-xs text-muted-foreground">Covers</h5>
        {#each unit.covered as requirement, i (i)}
          <p class="break-words">{requirement.requirement}</p>
          <ul class="list-disc pl-5">
            {#each requirement.scenarios as scenario, j (j)}
              <li class="break-words">{scenario}</li>
            {/each}
          </ul>
        {/each}
      </div>
      <div>
        <h5 class="text-xs text-muted-foreground">Output of the base run</h5>
        {#if unit.run.output === ""}
          <p class="text-muted-foreground">None</p>
        {:else}
          <pre
            class="max-h-60 overflow-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap">{unit
              .run.output}</pre>
        {/if}
      </div>
    </div>
  </details>
</section>
