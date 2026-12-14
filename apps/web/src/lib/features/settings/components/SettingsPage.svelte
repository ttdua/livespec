<script lang="ts">
  import { SETTINGS_TABS, TAB_LABELS, type ParamSource } from "../domain/tab.ts";
  import { useSettingsTab } from "../hooks/use-settings-tab.svelte.ts";
  import AppTab from "./AppTab.svelte";
  import McpTab from "./McpTab.svelte";
  import SkillsTab from "./SkillsTab.svelte";

  interface Props {
    params: () => ParamSource;
  }

  let { params }: Props = $props();
  const settings = useSettingsTab(() => params());
</script>

<main class="mx-auto flex max-w-5xl flex-col gap-4 p-6">
  <h1 class="text-2xl font-semibold">Settings</h1>
  <div role="tablist" aria-label="Settings areas" class="flex gap-4 border-b">
    {#each SETTINGS_TABS as tab (tab)}
      <a
        role="tab"
        href={settings.href(tab)}
        aria-selected={settings.tab === tab}
        class="text-muted-foreground aria-selected:text-foreground aria-selected:font-medium py-2 text-sm"
      >
        {TAB_LABELS[tab]}
      </a>
    {/each}
  </div>
  <div role="tabpanel" aria-label={TAB_LABELS[settings.tab]} class="flex flex-col gap-6">
    <svelte:boundary>
      {#if settings.tab === "app"}
        <AppTab />
      {:else if settings.tab === "skills"}
        <SkillsTab />
      {:else}
        <McpTab />
      {/if}
      {#snippet pending()}<p class="text-muted-foreground">Loading…</p>{/snippet}
      {#snippet failed(_error, reset)}
        <p role="alert" class="text-destructive">Settings could not be loaded.</p>
        <button type="button" onclick={reset}>Retry</button>
      {/snippet}
    </svelte:boundary>
  </div>
</main>
