<script lang="ts">
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import { useWaitingForYou } from "../hooks/use-waiting-for-you.svelte.ts";

  let { projectId }: { projectId: string } = $props();

  const waiting = useWaitingForYou(() => projectId);
</script>

{#if waiting.count > 0}
  <Badge>{waiting.count} waiting for you</Badge>
{/if}
