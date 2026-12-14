<script lang="ts">
  import type { ParamSource } from "../domain/page-state.ts";
  import { useUsagePage } from "../hooks/use-usage-page.svelte.ts";
  import { usePriceForms } from "../hooks/use-price-forms.svelte.ts";
  import PriceSettings from "./PriceSettings.svelte";
  import RetentionSetting from "./RetentionSetting.svelte";
  import UsageToolbar from "./UsageToolbar.svelte";
  import UsageView from "./UsageView.svelte";
  import WorkflowMetricsPanel from "./WorkflowMetricsPanel.svelte";

  interface Props {
    params: () => ParamSource;
  }

  let { params }: Props = $props();
  const page = useUsagePage(() => params());
  const forms = usePriceForms(page);
</script>

<main class="mx-auto flex max-w-5xl flex-col gap-8 p-6">
  <h1 class="text-2xl font-semibold">Usage</h1>
  <UsageToolbar {page} />

  <svelte:boundary>
    <UsageView {page} />
    {#snippet pending()}<p class="text-muted-foreground">Loading usage…</p>{/snippet}
    {#snippet failed(_error, reset)}
      <p role="alert" class="text-destructive">Usage could not be loaded.</p>
      <button type="button" onclick={reset}>Retry</button>
    {/snippet}
  </svelte:boundary>

  <section class="flex flex-col gap-3">
    <h2 class="text-lg font-medium">Workflow metrics</h2>
    <svelte:boundary>
      <WorkflowMetricsPanel metrics={await page.metrics} />
      {#snippet pending()}<p class="text-muted-foreground">Loading metrics…</p>{/snippet}
      {#snippet failed(_error, reset)}
        <p role="alert" class="text-destructive">Metrics could not be loaded.</p>
        <button type="button" onclick={reset}>Retry</button>
      {/snippet}
    </svelte:boundary>
  </section>

  <section class="flex flex-col gap-3">
    <h2 class="text-lg font-medium">Settings</h2>
    <svelte:boundary>
      <PriceSettings {forms} />
      <RetentionSetting />
      {#snippet pending()}<p class="text-muted-foreground">Loading settings…</p>{/snippet}
      {#snippet failed(_error, reset)}
        <p role="alert" class="text-destructive">Settings could not be loaded.</p>
        <button type="button" onclick={reset}>Retry</button>
      {/snippet}
    </svelte:boundary>
  </section>
</main>
