import { connectAccount, getAccounts } from "../remote/connections.remote.ts";
import { connectSchema } from "../schemas/connect.schema.ts";

export interface ConnectAccount {
  open: boolean;
  readonly accounts: ReturnType<typeof getAccounts>;
  readonly fields: typeof connectAccount.fields;
  readonly pending: boolean;
  readonly form: ReturnType<ReturnType<typeof connectAccount.preflight>["enhance"]>;
}

class ConnectAccountState implements ConnectAccount {
  open = $state(false);

  // Read only while the dialog is open: the listing screen itself never asks `gh` or tea.
  get accounts() {
    return getAccounts();
  }

  get fields() {
    return connectAccount.fields;
  }

  get pending() {
    return connectAccount.pending > 0;
  }

  get form() {
    return connectAccount.preflight(connectSchema).enhance(async (form) => {
      if (await form.submit()) this.open = false;
    });
  }
}

export function useConnectAccount(): ConnectAccount {
  return new ConnectAccountState();
}
