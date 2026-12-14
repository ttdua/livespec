<script lang="ts">
  interface Props {
    legend: string;
    options: readonly string[];
    /** Currently selected options; an empty selection means no limit. */
    selected: readonly string[] | null;
    /** The checkbox attributes of one option, from the form field. */
    input: (option: string, checked: boolean) => object;
  }

  let { legend, options, selected, input }: Props = $props();
</script>

<fieldset class="flex flex-wrap gap-x-3 gap-y-1 text-xs">
  <legend class="text-muted-foreground">{legend}</legend>
  {#each options as option (option)}
    <label class="flex items-center gap-1">
      <input {...input(option, selected?.includes(option) ?? false)} />
      {option}
    </label>
  {/each}
</fieldset>
