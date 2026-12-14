<script lang="ts">
  import { PHASE_KINDS, SESSION_ROLES } from "@livespec/contracts";
  import type { LibraryServerView } from "@livespec/mcp-library";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { ALL_PHASES, ALL_ROLES } from "../domain/copy.ts";
  import { limitText } from "../domain/format.ts";
  import { rootIssues } from "../domain/issues.ts";
  import type { OptInForm } from "../hooks/use-mcp-opt-in.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";
  import LimitPicker from "./LimitPicker.svelte";

  interface Props {
    projectId: string;
    server: LibraryServerView;
    form: OptInForm;
  }

  let { projectId, server, form }: Props = $props();
</script>

<li class="rounded-lg border p-3" aria-label={server.name}>
  <div class="flex flex-wrap items-baseline gap-x-4 text-sm">
    <strong>{server.name}</strong>
    <span>{server.optIn === null ? "Off" : "On"}</span>
    {#if server.optIn !== null}
      <span>{limitText(server.optIn.roles, ALL_ROLES)}</span>
      <span>{limitText(server.optIn.phaseKinds, ALL_PHASES)}</span>
    {/if}
  </div>
  <form {...form} class="flex flex-col gap-2 pt-2">
    <input {...form.fields.projectId.as("hidden", projectId)} />
    <input {...form.fields.name.as("hidden", server.name)} />
    <FieldIssues issues={rootIssues(form.fields.allIssues())} />
    <label class="flex items-center gap-2 text-xs">
      <input {...form.fields.on.as("checkbox", server.optIn !== null)} />
      On
    </label>
    <LimitPicker
      legend="Roles"
      options={SESSION_ROLES}
      selected={server.optIn?.roles ?? null}
      input={(option, checked) => form.fields.roles.as("checkbox", option, checked)}
    />
    <LimitPicker
      legend="Phases"
      options={PHASE_KINDS}
      selected={server.optIn?.phaseKinds ?? null}
      input={(option, checked) => form.fields.phaseKinds.as("checkbox", option, checked)}
    />
    <div>
      <Button type="submit" size="xs" variant="outline" disabled={form.pending > 0}>
        Save<span class="sr-only"> {server.name}</span>
      </Button>
    </div>
  </form>
</li>
