<script lang="ts">
  import type { SkillVersion } from "@livespec/skills";
  import * as Collapsible from "#lib/shared/components/ui/collapsible/index.ts";
  import { formatTime, shortHash } from "../domain/format.ts";

  interface Props {
    name: string;
    /** Newest first. */
    versions: readonly SkillVersion[];
  }

  let { name, versions }: Props = $props();
</script>

<Collapsible.Root>
  <Collapsible.Trigger class="text-xs underline"
    >Versions<span class="sr-only"> of {name}</span></Collapsible.Trigger
  >
  <Collapsible.Content>
    <ol class="text-xs">
      {#each versions as version (version.version)}
        <li>
          v{version.version} · {shortHash(version.contentHash)} · {version.revision.slice(0, 12)} · {formatTime(
            version.fetchedAt,
          )}
        </li>
      {/each}
    </ol>
  </Collapsible.Content>
</Collapsible.Root>
