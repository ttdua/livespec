<script lang="ts">
  import { page } from "$app/state";
</script>

<main class="mx-auto max-w-5xl p-6">
  {#if page.status === 404 && page.url.pathname.startsWith("/projects/")}
    <h1 class="text-lg font-semibold">Project not found</h1>
  {:else}
    <h1 class="text-lg font-semibold">{page.status}</h1>
    <p class="text-muted-foreground">{page.error?.message}</p>
  {/if}
</main>
