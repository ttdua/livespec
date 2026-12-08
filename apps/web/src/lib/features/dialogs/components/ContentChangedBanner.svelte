<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";

  let { onReload }: { onReload: () => Promise<void> } = $props();
</script>

<div
  role="status"
  class="flex items-center justify-between gap-2 border-b bg-muted px-4 py-2 text-sm"
>
  <span>Content changed</span>
  <Button size="sm" variant="outline" onclick={onReload}>Reload</Button>
</div>
