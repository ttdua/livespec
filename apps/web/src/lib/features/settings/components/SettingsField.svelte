<script lang="ts">
  import type { Snippet } from "svelte";
  import type { FormFieldIssue } from "../domain/issues.ts";
  import FieldIssues from "./FieldIssues.svelte";

  interface Props {
    label: string;
    issues?: readonly FormFieldIssue[] | undefined;
    /** Text under the control, e.g. a hint or `Set by environment`. */
    note?: string | undefined;
    control: Snippet<[{ "aria-describedby": string | undefined }]>;
  }

  let { label, issues = [], note, control }: Props = $props();
  const id = $props.id();
  const describedBy = $derived(
    [note === undefined ? undefined : `${id}-note`, issues.length > 0 ? `${id}-err-0` : undefined]
      .filter((part) => part !== undefined)
      .join(" ") || undefined,
  );
</script>

<div class="flex flex-col gap-1 text-xs">
  <label class="flex flex-col gap-1">
    {label}
    {@render control({ "aria-describedby": describedBy })}
  </label>
  {#if note !== undefined}<p id="{id}-note" class="text-muted-foreground">{note}</p>{/if}
  <FieldIssues {issues} id="{id}-err" />
</div>
