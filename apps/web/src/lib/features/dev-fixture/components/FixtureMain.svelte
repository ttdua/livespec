<script lang="ts">
  import type { MainPanelProps } from "#lib/features/dialogs/index.ts";
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/shared/components/ui/dropdown-menu/index.ts";
  import * as RadioGroup from "#lib/shared/components/ui/radio-group/index.ts";
  import { Textarea } from "#lib/shared/components/ui/textarea/index.ts";
  import { useFixtureActions } from "../hooks/use-fixture-actions.svelte.ts";
  import * as v from "valibot";
  import {
    FIXTURE_OPTIONS,
    fixtureBodySchema,
    fixtureOptionSchema,
    useFixtureAnswer,
  } from "../hooks/use-fixture-answer.svelte.ts";

  let { item, stale, dialogKey }: MainPanelProps = $props();

  const answer = useFixtureAnswer(() => dialogKey);
  const actions = useFixtureActions(() => dialogKey);
  const paragraphs = $derived(v.parse(fixtureBodySchema, item.body).paragraphs);
</script>

<div class="flex flex-col gap-4">
  <h2 class="text-lg font-medium">{item.title}</h2>
  <p>version: <span data-testid="version">{item.version}</span></p>
  <p>r pressed: {actions.pressed}</p>

  <RadioGroup.Root
    value={answer.option ?? ""}
    onValueChange={(value) => answer.setOption(value === "" ? null : v.parse(fixtureOptionSchema, value))}
    aria-label="Option"
  >
    {#each FIXTURE_OPTIONS as option (option)}
      <div class="flex items-center gap-2">
        <RadioGroup.Item value={option} id="{dialogKey}-{option}" />
        <label for="{dialogKey}-{option}">Option {option}</label>
      </div>
    {/each}
  </RadioGroup.Root>

  <Textarea
    aria-label="Notes"
    value={answer.notes}
    oninput={(e) => answer.setNotes(e.currentTarget.value)}
  />

  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}
        <Button {...props} variant="outline">Menu</Button>
      {/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content>
      <DropdownMenu.Item>First entry</DropdownMenu.Item>
    </DropdownMenu.Content>
  </DropdownMenu.Root>

  <Button disabled={stale} onclick={answer.submit}>Submit</Button>

  {#each { length: paragraphs } as _, n (n)}
    <p class="text-sm text-muted-foreground">Paragraph {n + 1}: lorem ipsum dolor sit amet.</p>
  {/each}
</div>
