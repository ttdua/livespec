<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Badge } from "../domain.ts";
  import BadgeList from "./BadgeList.svelte";

  let {
    badges,
    onOpen,
    children,
  }: { badges: readonly Badge[]; onOpen: () => void; children: Snippet } = $props();
</script>

<button
  type="button"
  class="flex w-full flex-wrap items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted"
  onclick={onOpen}
>
  {@render children()}
  <BadgeList {badges} />
</button>
