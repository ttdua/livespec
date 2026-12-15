<script lang="ts">
  import { Button } from "#lib/shared/components/ui/button/index.ts";
  import * as Dialog from "#lib/shared/components/ui/dialog/index.ts";
  import { useConnectAccount } from "../hooks/use-connect-account.svelte.ts";
  import AccountChoices from "./AccountChoices.svelte";

  const connect = useConnectAccount();
</script>

<Dialog.Root bind:open={connect.open}>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <Button {...props}>Connect</Button>
    {/snippet}
  </Dialog.Trigger>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Connect an account</Dialog.Title>
      <Dialog.Description>Accounts found through gh and the tea config.</Dialog.Description>
    </Dialog.Header>
    <form class="flex flex-col gap-3" {...connect.form}>
      <svelte:boundary>
        <AccountChoices {connect} />
        {#snippet pending()}
          <p class="text-muted-foreground">Looking for accounts…</p>
        {/snippet}
      </svelte:boundary>
      <Dialog.Footer>
        <Button type="submit" disabled={connect.pending}>Connect</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
