<script lang="ts">
  import { usePoolsLive } from "../hooks/use-pools-live.svelte.ts";
  import OrchestratorSection from "./OrchestratorSection.svelte";
  import RuntimesSection from "./RuntimesSection.svelte";
  import WorkerModelsSection from "./WorkerModelsSection.svelte";

  usePoolsLive();
</script>

<RuntimesSection />
<OrchestratorSection />
<WorkerModelsSection />
