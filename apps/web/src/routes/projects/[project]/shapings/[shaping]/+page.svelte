<script lang="ts">
  import { page } from "$app/state";
  import { useItemPage } from "#lib/features/timelines/index.ts";

  const link = useItemPage(() => ({
    projectId: page.params.project ?? "",
    kind: "shaping",
    id: page.params.shaping ?? "",
  }));
  await link.opened();
</script>
