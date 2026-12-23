<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { useConfirm } from "../hooks/use-confirm.svelte.ts";

  interface Props {
    label: string;
    question: string;
    /** An action runs; the button does nothing meanwhile. */
    busy: boolean;
    onConfirm: () => void;
  }

  let { label, question, busy, onConfirm }: Props = $props();
  const uid = $props.id();
  let trigger = $state<HTMLElement | null>(null);
  const confirm = useConfirm(
    () => trigger,
    () => onConfirm(),
    () => busy,
  );
</script>

<Button
  bind:ref={trigger}
  variant="outline"
  size="sm"
  aria-expanded={confirm.asking}
  aria-disabled={busy}
  class="aria-disabled:opacity-50"
  onclick={confirm.toggle}
>
  {label}
</Button>
{#if confirm.asking}
  <div role="group" aria-labelledby={uid} class="flex basis-full flex-col gap-2 text-sm">
    <span id={uid}>{question}</span>
    <div class="flex gap-2">
      <Button
        size="sm"
        aria-describedby={uid}
        aria-disabled={busy}
        class="aria-disabled:opacity-50"
        onclick={confirm.confirm}
        {@attach (node: HTMLElement) => node.focus()}
      >
        Confirm
      </Button>
      <Button variant="ghost" size="sm" onclick={confirm.cancel}>Cancel</Button>
    </div>
  </div>
{/if}
