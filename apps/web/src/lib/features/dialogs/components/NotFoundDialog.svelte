<script lang="ts">
  import type { DialogRef } from "../domain.ts";

  let { ref }: { ref: DialogRef } = $props();
</script>

<div class="p-6">
  <h2 class="text-lg font-medium">Not found</h2>
  <p class="mt-2 text-sm text-muted-foreground">
    {ref.kind}: <span class="font-mono">{ref.id}</span>
  </p>
</div>
