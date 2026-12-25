<script lang="ts">
  import { useNow } from "#lib/shared/hooks/use-now.svelte.ts";
  import { sessionFields, type SessionBody } from "../domain.ts";
  import { useActionFocus } from "../hooks/use-action-focus.svelte.ts";
  import { useTimelineActions } from "../hooks/use-timeline-actions.svelte.ts";
  import ConfirmButton from "./ConfirmButton.svelte";

  interface Props {
    sessionId: string;
    title: string;
    body: SessionBody;
  }

  let { sessionId, title, body }: Props = $props();
  const clock = useNow();
  const commands = useTimelineActions();
  let heading = $state<HTMLElement | null>(null);
  let group = $state<HTMLElement | null>(null);
  useActionFocus(() => body.canStop, { group: () => group, heading: () => heading });
</script>

<div class="flex shrink-0 flex-col gap-2 border-b p-4 text-sm">
  <h2 bind:this={heading} tabindex="-1" class="text-lg font-medium break-words">{title}</h2>
  <dl class="flex flex-wrap gap-x-4 gap-y-1">
    {#each sessionFields(body, clock.now) as field (field.label)}
      <div class="flex gap-1">
        <dt class="text-muted-foreground">{field.label}</dt>
        <dd>{field.value}</dd>
      </div>
    {/each}
  </dl>
  {#if body.held}<p class="font-medium">Waits for your message</p>{/if}
  {#if body.canStop}
    <div
      bind:this={group}
      tabindex="-1"
      role="group"
      aria-label="Actions"
      class="flex flex-wrap items-center gap-2"
    >
      <ConfirmButton
        label="Stop"
        question="Stop this session? Only this session is closed."
        busy={commands.running !== undefined}
        onConfirm={() => void commands.stop(sessionId)}
      />
    </div>
  {/if}
  {#if commands.refusal !== undefined}
    <p role="alert" class="text-destructive">{commands.refusal}</p>
  {/if}
</div>
