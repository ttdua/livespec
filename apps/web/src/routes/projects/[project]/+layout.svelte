<script lang="ts">
  import { page } from "$app/state";
  import {
    setNotificationPermission,
    useBrowserNotifications,
    useNotificationPermission,
  } from "#lib/features/notifications/index.ts";
  import { useChatShortcut } from "#lib/features/chat/index.ts";
  import { ProjectHeader, ProjectNav, useProject } from "#lib/features/shell/index.ts";

  let { children } = $props();

  const id = $derived(page.params.project ?? "");
  setNotificationPermission(useNotificationPermission());
  useBrowserNotifications(() => id);
  useChatShortcut(() => id);
  const view = useProject(() => id);
  const project = $derived(await view.loaded());
</script>

<main class="mx-auto flex max-w-5xl flex-col gap-4 p-6">
  <ProjectHeader {id} name={project.name} />
  <ProjectNav {id} />
  {@render children()}
</main>
