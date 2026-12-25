<script lang="ts">
  import type { DeniedFor } from "@livespec/mcp-library";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import { denialText } from "../domain/format.ts";
  import { rootIssues } from "../domain/issues.ts";
  import { useRuntimeDenial } from "../hooks/use-runtime-denial.svelte.ts";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    projectId: string;
    agentId: string;
    kind: "server" | "tool";
    name: string;
    deniedFor: DeniedFor;
    /** Roles the select offers, `all` first. */
    roles: readonly string[];
    allLabel: string;
    hint?: string | undefined;
    /** The tools of a server, for display. */
    detail?: string | undefined;
  }

  let { projectId, agentId, kind, name, deniedFor, roles, allLabel, hint, detail }: Props =
    $props();
  const denial = useRuntimeDenial(() => projectId);
  const form = $derived(denial.row(agentId, kind, name));
</script>

<li class="flex flex-col gap-1 text-sm" aria-label="{kind} {name}">
  <div class="flex flex-wrap items-baseline gap-x-3">
    <strong>{name}</strong>
    <span class="text-muted-foreground text-xs">{kind}</span>
    <span>{denialText(deniedFor)}</span>
  </div>
  {#if detail !== undefined && detail !== ""}<p class="text-muted-foreground text-xs">
      {detail}
    </p>{/if}
  {#if hint !== undefined}<p class="text-xs text-amber-600">{hint}</p>{/if}
  <form {...form} class="flex flex-wrap items-center gap-2">
    <input {...form.fields.projectId.as("hidden", projectId)} />
    <input {...form.fields.agentId.as("hidden", agentId)} />
    <input {...form.fields.kind.as("hidden", kind)} />
    <input {...form.fields.name.as("hidden", name)} />
    <select
      {...form.fields.role.as("select", "all")}
      aria-label="Role"
      class="border-input bg-background h-6 rounded-lg border px-1 text-xs"
    >
      {#each roles as role (role)}
        <option value={role}>{role === "all" ? allLabel : role}</option>
      {/each}
    </select>
    <Button
      {...form.fields.action.as("submit", "deny")}
      size="xs"
      variant="outline"
      disabled={form.pending > 0}
    >
      Deny<span class="sr-only"> {name}</span>
    </Button>
    {#if deniedFor !== null}
      <Button
        {...form.fields.action.as("submit", "allow")}
        size="xs"
        variant="outline"
        disabled={form.pending > 0}
      >
        Remove denial<span class="sr-only"> {name}</span>
      </Button>
    {/if}
    <FieldIssues issues={rootIssues(form.fields.allIssues())} />
  </form>
</li>
