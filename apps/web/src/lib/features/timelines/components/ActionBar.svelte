<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { actionButtons, type ActionId, type TimelineRef } from "../domain.ts";
  import { useActionFocus } from "../hooks/use-action-focus.svelte.ts";
  import { useTimelineActions } from "../hooks/use-timeline-actions.svelte.ts";
  import ConfirmButton from "./ConfirmButton.svelte";

  interface Props {
    ref: TimelineRef;
    actions: readonly ActionId[];
    /** Takes the focus when the last action vanishes from under it. */
    heading: () => HTMLElement | null;
  }

  let { ref, actions, heading }: Props = $props();
  const commands = useTimelineActions();
  const buttons = $derived(actionButtons(ref.kind, actions));
  const busy = $derived(commands.running !== undefined);
  let group = $state<HTMLElement | null>(null);
  useActionFocus(() => buttons, { group: () => group, heading: () => heading() });
</script>

{#if buttons.length > 0}
  <div
    bind:this={group}
    tabindex="-1"
    role="group"
    aria-label="Actions"
    class="flex flex-wrap items-center gap-2"
  >
    {#each buttons as button (button.slot)}
      {#if button.question !== undefined}
        <ConfirmButton
          label={button.label}
          question={button.question}
          {busy}
          onConfirm={() => void commands.run(ref, button.id)}
        />
      {:else}
        <Button
          variant="outline"
          size="sm"
          aria-disabled={busy}
          class="aria-disabled:opacity-50"
          onclick={() => void commands.run(ref, button.id)}
        >
          {button.label}
        </Button>
      {/if}
    {/each}
  </div>
{/if}
{#if commands.refusal !== undefined}
  <p role="alert" class="text-sm text-destructive">{commands.refusal}</p>
{/if}
