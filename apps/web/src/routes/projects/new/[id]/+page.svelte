<script lang="ts">
  import { page } from "$app/state";
  import { CloneProgress } from "#lib/features/projects/index.ts";

  const id = $derived(page.params.id ?? "");
</script>

<main class="mx-auto flex max-w-3xl flex-col gap-4 p-6">
  <h1 class="text-lg font-semibold">Clone progress</h1>
  <CloneProgress {id} />
</main>
