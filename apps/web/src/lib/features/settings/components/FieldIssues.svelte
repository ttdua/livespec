<script lang="ts">
  import type { FormFieldIssue } from "../domain/issues.ts";

  interface Props {
    issues: readonly FormFieldIssue[];
    /** Id prefix; the first issue gets `<id>-0` for `aria-describedby`. */
    id?: string;
  }

  let { issues, id }: Props = $props();
</script>

{#each issues as issue, i (i)}
  <p
    id={id === undefined ? undefined : `${id}-${i}`}
    role="alert"
    class="text-destructive text-xs whitespace-pre-line"
  >
    {issue.message}
  </p>
{/each}
