<script lang="ts">
  import { untrack } from "svelte";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import type { ComposerHook } from "../hooks/use-composer.svelte.ts";
  import { useComposerEditor } from "../hooks/use-composer-editor.svelte.ts";
  import MentionPicker from "./MentionPicker.svelte";

  interface Props {
    projectId: string;
    composer: ComposerHook;
    /** Label of the thread being replied to. */
    replyLabel?: string | undefined;
  }

  let { projectId, composer, replyLabel }: Props = $props();

  const pickerId = $props.id();
  const editor = useComposerEditor(untrack(() => composer));
</script>

<form {...composer.form} class="relative flex flex-col gap-1 border-t p-3">
  <input {...composer.fields.projectId.as("hidden", projectId)} />
  <input {...composer.fields.text.as("hidden", composer.text)} />
  <input {...composer.fields.key.as("hidden", composer.key)} />
  {#if composer.reply !== undefined}
    <input
      {...composer.fields.thread.as(
        "hidden",
        `${composer.reply.thread.kind}:${composer.reply.thread.id}`,
      )}
    />
    <input {...composer.fields.replyTo.as("hidden", composer.reply.messageId)} />
  {/if}
  {#if composer.picker !== undefined}
    <MentionPicker picker={composer.picker} id={pickerId} onChoose={editor.choose} />
  {/if}
  {#if composer.reply !== undefined}
    <div class="flex items-center gap-2 text-xs text-muted-foreground">
      <span>Replying in {replyLabel ?? composer.reply.thread.id}</span>
      <Button type="button" variant="ghost" size="xs" onclick={() => composer.setReply(undefined)}>
        Cancel reply
      </Button>
    </div>
  {/if}
  <div class="flex items-end gap-2">
    <div
      bind:this={editor.node}
      role="textbox"
      tabindex="0"
      contenteditable="true"
      aria-label="Message"
      aria-multiline="true"
      aria-controls={composer.picker === undefined ? undefined : pickerId}
      aria-activedescendant={composer.picker === undefined || composer.picker.items.length === 0
        ? undefined
        : `${pickerId}-${composer.picker.index}`}
      aria-autocomplete="list"
      class="border-input max-h-40 min-h-9 min-w-0 flex-1 overflow-y-auto rounded-lg border bg-transparent px-2.5 py-1.5 text-sm whitespace-pre-wrap outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      oninput={editor.onInput}
      onkeydown={editor.onKeydown}
      onkeyup={(e) => {
        if (e.key.startsWith("Arrow")) editor.onCaret();
      }}
      onclick={editor.onCaret}
    ></div>
    <Button type="submit" disabled={composer.pending}>Send</Button>
  </div>
  {#if composer.error !== undefined}
    <p role="alert" class="text-destructive text-xs">{composer.error}</p>
  {/if}
  {#if composer.notSaved}
    <p role="status" class="text-xs text-muted-foreground">draft not saved</p>
  {/if}
</form>
