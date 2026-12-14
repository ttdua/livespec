<script lang="ts">
  import { resolve } from "$app/paths";
  import { getGreeting } from "./greeting.remote";
</script>

<h1>{await getGreeting()}</h1>
<a href={resolve("/usage")}>Usage</a>
<a href={resolve("/settings")}>Settings</a>
