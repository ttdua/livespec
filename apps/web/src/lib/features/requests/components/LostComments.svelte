<script lang="ts">
  import { plainText } from "#lib/features/references/domain.ts";
  import { Textarea } from "#lib/shared/components/ui/textarea/index.ts";
  import { commentLabel, lostComments } from "../domain.ts";
  import type { AnswerDraftHook } from "../requests.types.ts";
  import { useComments } from "../hooks/use-comments.svelte.ts";

  interface Props {
    /** The targets of the shown items. */
    targets: ReadonlySet<string>;
    draft: AnswerDraftHook;
    /** An answer is on its way. */
    locked: boolean;
  }

  let { targets, draft, locked }: Props = $props();
  const uid = $props.id();
  const comments = useComments({ draft: () => draft, locked: () => locked });
  const lost = $derived(lostComments(draft.value.comments, targets));
</script>

{#if lost.length > 0}
  <section aria-labelledby={uid} class="flex flex-col gap-2 text-sm">
    <h3 id={uid} class="font-medium">About something that is no longer there</h3>
    <form class="flex flex-col gap-2" onsubmit={(event) => event.preventDefault()}>
      {#each lost as comment (comment.target)}
        {const label = $derived(plainText(commentLabel(comment)))}
        <div class="flex flex-col gap-1">
          <span class="text-xs break-words text-muted-foreground">{label}</span>
          <Textarea
            aria-label="Comment on {label}"
            class="min-h-10"
            readonly={locked}
            value={comment.text}
            oninput={(e) => comments.write({ ...comment, text: e.currentTarget.value })}
            onblur={() => comments.left(comment.target)}
          />
        </div>
      {/each}
    </form>
  </section>
{/if}
