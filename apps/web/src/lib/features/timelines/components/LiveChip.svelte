<script lang="ts">
  import type { Reference } from "@livespec/references";
  import { ReferenceChip } from "#lib/features/references/index.ts";
  import { useChipRefresh } from "../hooks/use-chip-refresh.svelte.ts";
  import type { LiveItem } from "../hooks/use-live-refresh.svelte.ts";

  interface Props {
    projectId: string;
    label: string;
    reference: Reference;
    live: LiveItem;
  }

  let { projectId, label, reference, live }: Props = $props();
  useChipRefresh(
    () => projectId,
    () => reference,
    { version: () => live.version(), latest: () => live.latest() },
  );
</script>

<ReferenceChip {projectId} {label} {reference} trackVersion={false} />
