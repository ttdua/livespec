<script lang="ts">
  import SettingsLayout from "#lib/features/settings/components/SettingsLayout.svelte";

  let { children } = $props();
</script>

<SettingsLayout>{@render children()}</SettingsLayout>
