<script lang="ts">
  import { plainText } from "#lib/features/references/domain.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import type { InputView } from "../domain.ts";

  interface Props {
    projectId: string;
    input: InputView;
  }

  let { projectId, input }: Props = $props();
  const uid = $props.id();
  let isOpen = $state(false);
</script>

<li class="flex flex-col gap-1 py-2">
  <button
    type="button"
    class="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-muted"
    aria-expanded={isOpen}
    aria-controls={isOpen ? uid : undefined}
    onclick={() => (isOpen = !isOpen)}
  >
    <span class="text-xs text-muted-foreground">{input.class}</span>
    <span class="min-w-0 flex-1 truncate">{plainText(input.firstLine)}</span>
    <Badge variant="secondary">{input.state}</Badge>
  </button>
  {#if input.ackLine !== undefined}
    <p class="px-2 text-xs break-words text-muted-foreground">
      <RichText {projectId} text={input.ackLine} />
    </p>
  {/if}
  {#if isOpen}
    <p id={uid} class="px-2 break-words"><RichText {projectId} text={input.text} /></p>
  {/if}
</li>
