<script lang="ts">
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";

  interface Props {
    title: string;
    status: string;
  }

  let { title, status }: Props = $props();
</script>

<span class="inline-flex max-w-full items-center gap-1 text-sm">
  <span class="text-xs text-muted-foreground">shaping</span>
  <span class="truncate">{title}</span>
  <Badge variant="secondary">{status}</Badge>
</span>
