<script lang="ts">
  import type { Reference } from "@livespec/references";
  import type { LiveItem } from "#lib/features/dialogs/index.ts";
  import { useChipRefresh } from "../hooks/use-chip-refresh.svelte.ts";
  import ReferenceChip from "./ReferenceChip.svelte";

  interface Props {
    projectId: string;
    label: string;
    reference: Reference;
    live: LiveItem;
    /** The reference holds a version it was stored with, so the chip may say `changed`. */
    trackVersion?: boolean;
  }

  let { projectId, label, reference, live, trackVersion = false }: Props = $props();
  useChipRefresh(
    () => projectId,
    () => reference,
    { version: () => live.version(), latest: () => live.latest() },
  );
</script>

<ReferenceChip {projectId} {label} {reference} {trackVersion} />
