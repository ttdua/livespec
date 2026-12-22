// Lint reads this instead of Svelte's declaration, which `svelte-check --tsgo` blanks in node_modules.
declare module "*.svelte" {
  import type { SvelteComponent } from "svelte";
  import type { LegacyComponentType } from "svelte/legacy";
  const Comp: LegacyComponentType;
  type Comp = SvelteComponent;
  export default Comp;
}
