<script lang="ts">
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import type { Badge as BadgeData } from "../domain.ts";

  let { badges }: { badges: readonly BadgeData[] } = $props();
</script>

{#each badges as badge (badge.changeId)}
  <Badge variant="secondary">Being changed by {badge.name}</Badge>
{/each}
