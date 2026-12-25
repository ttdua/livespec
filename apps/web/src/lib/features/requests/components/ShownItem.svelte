<script lang="ts">
  import { getDialogStack, type LiveItem } from "#lib/features/dialogs/index.ts";
  import { plainText } from "#lib/features/references/domain.ts";
  import { LiveChip, ReferenceChip } from "#lib/features/references/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import type { ShownEvidence } from "../domain.ts";

  interface Props {
    projectId: string;
    item: ShownEvidence;
    /** The dialog item the chip is shown in. */
    live: LiveItem;
  }

  let { projectId, item, live }: Props = $props();
  const dialogs = getDialogStack();
</script>

{#if "sessionId" in item}
  <Button
    variant="outline"
    size="xs"
    onclick={() => dialogs.open({ kind: "session", id: item.sessionId })}
  >
    Session
  </Button>
{:else if item.reference.kind === "issue" || item.reference.kind === "pull-request"}
  <ReferenceChip
    {projectId}
    label={plainText(item.label)}
    reference={item.reference}
    trackVersion={false}
  />
{:else}
  <LiveChip
    {projectId}
    label={plainText(item.label)}
    reference={item.reference}
    trackVersion={item.trackVersion}
    {live}
  />
{/if}
