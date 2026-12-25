<script lang="ts">
  import type { WorkerAgent } from "@livespec/model-pools";
  import { issuesFor, type FormFieldIssue } from "../domain/issues.ts";
  import type { RuntimeEditHandle } from "../hooks/use-runtimes.svelte.ts";
  import { DELIVERIES } from "../schemas/worker-pool.schema.ts";
  import SettingsField from "./SettingsField.svelte";

  interface Props {
    fields: Pick<
      RuntimeEditHandle["fields"],
      "command" | "args" | "skillDelivery" | "sessionLimit"
    >;
    issues: readonly FormFieldIssue[] | undefined;
    /** What the fields start with and return to after a save. */
    values: Pick<WorkerAgent, "command" | "args" | "skillDelivery" | "sessionLimit">;
  }

  let { fields, issues, values }: Props = $props();
  const inputClass = "border-input bg-background h-8 rounded-lg border px-2 text-sm";
</script>

<SettingsField label="Command" issues={issuesFor(issues, "command")}>
  {#snippet control(aria)}
    <input {...fields.command.as("text", values.command)} {...aria} class={inputClass} />
  {/snippet}
</SettingsField>
<SettingsField label="Arguments" note="One per line." issues={issuesFor(issues, "args")}>
  {#snippet control(aria)}
    <textarea
      {...fields.args.as("text", values.args.join("\n"))}
      {...aria}
      class="border-input bg-background min-h-16 rounded-lg border px-2 py-1 text-sm"></textarea>
  {/snippet}
</SettingsField>
<SettingsField label="Skill delivery" issues={issuesFor(issues, "skillDelivery")}>
  {#snippet control(aria)}
    <select
      {...fields.skillDelivery.as("select", values.skillDelivery)}
      {...aria}
      defaultValue={values.skillDelivery}
      class={inputClass}
    >
      {#each DELIVERIES as delivery (delivery)}
        <option value={delivery}>{delivery}</option>
      {/each}
    </select>
  {/snippet}
</SettingsField>
<SettingsField label="Session limit" issues={issuesFor(issues, "sessionLimit")}>
  {#snippet control(aria)}
    <input
      {...fields.sessionLimit.as("number", values.sessionLimit)}
      {...aria}
      step="any"
      class={inputClass}
    />
  {/snippet}
</SettingsField>
