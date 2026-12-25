<script lang="ts">
  import type { Snippet } from "svelte";
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { SETTINGS_PAGES } from "../domain/settings-pages.ts";

  interface Props {
    children: Snippet;
  }

  let { children }: Props = $props();
  const links = SETTINGS_PAGES.map(({ path, label }) => ({ label, href: resolve(path) }));
  const current = $derived(links.find((link) => link.href === page.url.pathname));
</script>

<main class="mx-auto flex max-w-5xl flex-col gap-4 p-6">
  <h1 class="text-2xl font-semibold">Settings</h1>
  <nav aria-label="Settings sections" class="flex gap-4 border-b">
    {#each links as link (link.href)}
      <a
        href={link.href}
        aria-current={link === current ? "page" : undefined}
        class="text-muted-foreground aria-[current=page]:text-foreground aria-[current=page]:font-medium py-2 text-sm"
      >
        {link.label}
      </a>
    {/each}
  </nav>
  <section aria-label={current?.label} class="flex flex-col gap-6">
    {#key page.url.pathname}
      <svelte:boundary>
        {@render children()}
        {#snippet pending()}<p class="text-muted-foreground">Loading…</p>{/snippet}
        {#snippet failed(_error, reset)}
          <p role="alert" class="text-destructive">Settings could not be loaded.</p>
          <button type="button" onclick={reset}>Retry</button>
        {/snippet}
      </svelte:boundary>
    {/key}
  </section>
</main>
