<script lang="ts">
  import { useAppConfig } from "../hooks/use-app-config.svelte.ts";
  import AppConfigForm from "./AppConfigForm.svelte";
  import AppSettingsForm from "./AppSettingsForm.svelte";
  import FailedEffectsSection from "./FailedEffectsSection.svelte";

  const app = useAppConfig();
  const config = $derived(await app.config);
</script>

<section class="flex flex-col gap-3" aria-labelledby="app-config-title">
  <h2 id="app-config-title" class="text-lg font-medium">Configuration</h2>
  {#if config.status === "unreadable"}
    <p role="alert" class="text-destructive text-sm">{config.message}</p>
  {:else}
    <AppConfigForm view={config.fields} form={app.form} />
  {/if}
</section>
<AppSettingsForm />
<FailedEffectsSection />
