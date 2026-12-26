<script lang="ts">
  import type { RequestKind } from "@livespec/contracts";
  import type { LiveItem } from "#lib/features/dialogs/index.ts";
  import { Badge } from "#lib/shared/components/ui/badge/index.ts";
  import { REQUEST_KIND_LABELS } from "#lib/shared/domain/request-kind-label.ts";
  import { formatSince } from "#lib/shared/domain/since.ts";
  import type { RequestHeader } from "../domain.ts";
  import ShownItem from "./ShownItem.svelte";

  interface Props {
    projectId: string;
    kind: RequestKind;
    header: RequestHeader;
    live: LiveItem;
    now: number;
  }

  let { projectId, kind, header, live, now }: Props = $props();
  const since = $derived(formatSince(header.openedAt, now));
</script>

<div
  role="group"
  aria-label="Request header"
  class="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
>
  <span class="font-medium text-foreground">{REQUEST_KIND_LABELS[kind]}</span>
  <ShownItem {projectId} item={header.subject} {live} />
  {#if header.phase !== undefined}<span>{header.phase}</span>{/if}
  {#if header.unit !== undefined}<ShownItem {projectId} item={header.unit} {live} />{/if}
  {#if header.attempt !== undefined}<span>Attempt {header.attempt}</span>{/if}
  {#if header.sessionId !== undefined}
    <ShownItem {projectId} item={{ sessionId: header.sessionId }} {live} />
  {/if}
  <time datetime={header.openedAt}>asked {since === "just now" ? since : `${since} ago`}</time>
  <Badge variant={header.blocking ? "secondary" : "outline"}>
    {header.blocking ? "Blocking" : "Not blocking"}
  </Badge>
</div>
