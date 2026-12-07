<script lang="ts">
  import { getGreeting } from "./greeting.remote";
</script>

<h1>{await getGreeting()}</h1>
