<script lang="ts">
  import { plainText } from "#lib/features/references/domain.ts";
  import { RichText } from "#lib/features/references/index.ts";
  import { commentLabel, type CommentView } from "../domain.ts";

  interface Props {
    projectId: string;
    comments: readonly CommentView[];
    /** Names the list. */
    label: string;
  }

  let { projectId, comments, label }: Props = $props();
</script>

{#if comments.length > 0}
  <ul aria-label={label} class="flex flex-col gap-1">
    {#each comments as comment, i (i)}
      <li class="break-words">
        <span class="block text-xs text-muted-foreground">{plainText(commentLabel(comment))}</span>
        <RichText {projectId} text={comment.text} />
      </li>
    {/each}
  </ul>
{/if}
