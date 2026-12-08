<script lang="ts">
  import { page } from "$app/state";
  import { resolve } from "$app/paths";

  let { id }: { id: string } = $props();

  const links = $derived([
    { label: "Shapings", href: resolve("/projects/[project]/shapings", { project: id }) },
    { label: "Changes", href: resolve("/projects/[project]", { project: id }) },
    { label: "Specs", href: resolve("/projects/[project]/specs", { project: id }) },
  ]);
</script>

<nav aria-label="Project views" class="flex gap-4 border-b">
  {#each links as link (link.href)}
    <a
      href={link.href}
      aria-current={page.url.pathname === link.href ? "page" : undefined}
      class="py-2 text-sm text-muted-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground"
    >
      {link.label}
    </a>
  {/each}
</nav>
