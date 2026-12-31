<script lang="ts">
  import { earlierComments } from "../domain/comments.ts";
  import type { RequestViewProps } from "../request-views.ts";
  import CommentBox from "./CommentBox.svelte";

  interface Props {
    view: RequestViewProps["view"];
    draft: RequestViewProps["draft"];
    sending: RequestViewProps["sending"];
    target: string;
    /** What a person reads for the item. */
    label: string;
  }

  let { view, draft, sending, target, label }: Props = $props();
</script>

<CommentBox
  {target}
  {label}
  {draft}
  locked={sending}
  closed={view.answer.kind !== "form"}
  earlier={earlierComments(view.earlier, target)}
/>
