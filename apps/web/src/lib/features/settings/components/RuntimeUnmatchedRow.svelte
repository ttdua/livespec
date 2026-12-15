<script lang="ts">
  import type { Denial } from "@livespec/mcp-library";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { ALL_ROLES } from "../domain/copy.ts";
  import { rootIssues } from "../domain/issues.ts";
  import type { DenialForm } from "../hooks/use-runtime-denial.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    projectId: string;
    agentId: string;
    entry: Denial;
    form: DenialForm;
  }

  let { projectId, agentId, entry, form }: Props = $props();
</script>

<li class="flex items-center gap-2">
  <span>{entry.kind} {entry.name}: {entry.role ?? ALL_ROLES}</span>
  <form {...form} class="flex items-center gap-2">
    <input {...form.fields.projectId.as("hidden", projectId)} />
    <input {...form.fields.agentId.as("hidden", agentId)} />
    <input {...form.fields.kind.as("hidden", entry.kind)} />
    <input {...form.fields.name.as("hidden", entry.name)} />
    <input {...form.fields.role.as("hidden", entry.role ?? "all")} />
    <input {...form.fields.action.as("hidden", "allow")} />
    <Button type="submit" size="xs" variant="outline" disabled={form.pending > 0}>
      Remove denial<span class="sr-only"> {entry.name}</span>
    </Button>
    <FieldIssues issues={rootIssues(form.fields.allIssues())} />
  </form>
</li>
