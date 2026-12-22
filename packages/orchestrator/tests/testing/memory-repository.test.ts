import { inMemoryChatStore } from "./memory-repository.ts";
import { describeChatStoreContract } from "./repository-contract.ts";

describeChatStoreContract("in-memory", async () => ({
  store: inMemoryChatStore(),
  dispose: async () => {},
}));
