<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { choiceLabel } from "../domain/question.ts";
  import type { ChatEntryView, RelatedView } from "../domain/views.ts";

  interface Props {
    question: NonNullable<ChatEntryView["question"]>;
    related: RelatedView | undefined;
    refusal: string | undefined;
    onPick: (index: number) => void;
  }

  let { question, related, refusal, onPick }: Props = $props();
</script>

<div role="group" aria-label="Choices" class="flex flex-wrap gap-2">
  {#each question.choices as choice, index (index)}
    <Button
      variant={question.chosen === index ? "secondary" : "outline"}
      size="xs"
      class="h-auto min-h-6 max-w-full shrink py-0.5 text-left wrap-anywhere whitespace-normal"
      disabled={!question.open}
      aria-pressed={question.chosen === index ? true : undefined}
      onclick={() => onPick(index)}
    >
      {#if question.chosen === index}
        <CheckIcon aria-hidden="true" />
      {/if}
      {choiceLabel(choice, related)}
    </Button>
  {/each}
</div>
{#if refusal !== undefined}
  <span role="alert" class="text-xs text-destructive">{refusal}</span>
{/if}
