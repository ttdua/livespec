<script lang="ts">
  import { page } from "$app/state";
  import { SpecsPage } from "#lib/features/specs/index.ts";
</script>

<SpecsPage id={page.params.project ?? ""} />
