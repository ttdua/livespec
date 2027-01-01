<script lang="ts">
  import { PRIORITIES } from "@livespec/contracts";
  import type { Snippet } from "svelte";
  import { RichText } from "#lib/features/references/index.ts";
  import type { ChangeCard } from "../domain/change-cards.ts";
  import type { ChangeIssues } from "../domain/edit-issues.ts";
  import type { ProposalEdits } from "../hooks/use-proposal-edits.svelte.ts";
  import DependencyPicker from "./DependencyPicker.svelte";

  interface Props {
    projectId: string;
    card: ChangeCard;
    /** Set while the change can be edited. */
    edits: ProposalEdits | undefined;
    /** An answer is on its way. */
    locked: boolean;
    issues: ChangeIssues | undefined;
    comment: Snippet<[target: string, label: string]>;
  }

  let { projectId, card, edits, locked, issues, comment }: Props = $props();
  const uid = $props.id();
</script>

<section aria-labelledby={uid} class="flex flex-col gap-2 rounded-lg border p-3">
  <h4 id={uid} class="font-medium break-all">{card.title}</h4>
  {#if card.taken !== undefined}
    <p class="text-xs text-muted-foreground">{card.taken}</p>
  {/if}
  {#each card.sections as section (section.heading)}
    <div>
      <h5 class="text-xs text-muted-foreground">{section.heading}</h5>
      {#each section.lines as line, i (i)}
        <p class="break-words whitespace-pre-wrap"><RichText {projectId} text={line} /></p>
      {/each}
    </div>
  {/each}
  {#if edits === undefined}
    <p>Priority: {card.edit.priority}</p>
    {#if card.dependsOn.length > 0}
      <p class="break-words">Depends on: {card.dependsOn.join(", ")}</p>
    {/if}
  {:else}
    <form class="flex flex-col items-start gap-2" onsubmit={(event) => event.preventDefault()}>
      <label class="flex w-full flex-col gap-1">
        <span class="text-xs text-muted-foreground">Name</span>
        <input
          type="text"
          class="h-8 rounded-lg border border-input bg-background px-2"
          aria-describedby="{uid}-name"
          aria-invalid={issues?.name !== undefined}
          readonly={locked}
          value={card.edit.base}
          oninput={(e) => edits.rename(card.index, e.currentTarget.value)}
        />
      </label>
      <p id="{uid}-name" class="text-xs text-destructive empty:hidden">{issues?.name}</p>
      <label class="flex flex-col gap-1">
        <span class="text-xs text-muted-foreground">Priority</span>
        <select
          class="h-8 rounded-lg border border-input bg-background px-2"
          disabled={locked}
          value={card.edit.priority}
          onchange={(e) => edits.prioritize(card.index, e.currentTarget.value)}
        >
          {#each PRIORITIES as priority (priority)}
            <option value={priority}>{priority}</option>
          {/each}
        </select>
      </label>
      <DependencyPicker
        options={card.options}
        {locked}
        issue={issues?.dependsOn}
        onchange={(dependency, on) => edits.depend(card.index, dependency, on)}
      />
      {#if issues !== undefined}
        <p class="text-xs text-muted-foreground">
          An invalid value is not sent with Request changes.
        </p>
      {/if}
    </form>
  {/if}
  {@render comment(card.target, card.label)}
</section>
